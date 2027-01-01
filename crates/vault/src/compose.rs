//! What a shell sends to make or change an item, checked against the
//! kind's [`Template`](crate::template::Template) and turned into the
//! plain fields a version is sealed from.
//!
//! An edit names **every** field the item has, each with what to do:
//! [`Change::Keep`] (left as it was: a secret the person did not retype is
//! never sent back), [`Change::Set`], [`Change::Generate`] (the core makes
//! the value; the shell never sees it until a reveal) or
//! [`Change::Remove`]. A field the edit does not name is refused rather
//! than guessed at, so a stale editor cannot drop a secret by leaving it
//! out. Secrets arrive as bytes ([`FieldInput::Secret`]) and plain values
//! as text; a secret sent as text is refused.

use lockdown_crypto::generator::{PasswordRule, Recipe, SiteRule, generate_password};
use zeroize::Zeroizing;

use crate::crown_jewel::CrownJewelDefault;
use crate::field::{FieldKind, FieldValue, PlainField};
use crate::item::{ItemClass, ItemKind};
use crate::organization::{ORG_FOLDER, ORG_TAGS, ensure_org_fields, is_org_field, normalize_tags};
use crate::template::{
    CUSTOM_KINDS, Control, FieldTemplate, TEMPLATE_FIELD, Template, card_brand, template_for,
    template_of,
};
use crate::user_template::{TEMPLATE_FIELD_PREFIX, UserTemplate};
use crate::{Error, Result};

/// The match rule a new web address gets (the importers' default).
pub const DEFAULT_MATCH_RULE: &str = "exact_host";

/// Fields whose id starts with this are kept by Lockdown itself, not by a
/// person: the security center's per-item settings (`lockdown.security`,
/// docs/plan/13-security-center.md). They sync and export with the item
/// like any field, a shell never sees them in `show`, an edit keeps them
/// without naming them, and an add or edit that names one is refused.
pub const RESERVED_PREFIX: &str = "lockdown.";

/// Whether `field_id` is one of Lockdown's own ([`RESERVED_PREFIX`]).
pub fn is_reserved(field_id: &str) -> bool {
    field_id.starts_with(RESERVED_PREFIX)
}

/// A value as a shell sends it.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum FieldInput {
    /// A plain value (text, a date, an address, a choice).
    Text(String),
    /// A secret, as the bytes the shell read from its own control; wiped
    /// when dropped.
    Secret(Zeroizing<Vec<u8>>),
    /// Yes or no.
    Flag(bool),
    /// A web address with the rule it matches pages by (02-model §10; one
    /// of [`MATCH_RULES`]). Plain [`FieldInput::Text`] keeps a stored rule
    /// on an edit and takes [`DEFAULT_MATCH_RULE`] on a new address.
    Url {
        /// The address.
        value: String,
        /// The rule, as the matcher names it.
        match_rule: String,
    },
}

/// The match rules a web address may carry, as `lockdown_matcher::MatchRule`
/// names them on the wire.
pub const MATCH_RULES: &[&str] = &[
    "exact_host",
    "base_domain",
    "equivalent",
    "starts_with",
    "never",
];

/// What to do with one field.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Change {
    /// Leave it as it is (an edit only).
    Keep,
    /// Give it this value.
    Set(FieldInput),
    /// Make a new value with the field's generator.
    Generate,
    /// Make a new value with the person's options (D230), within a site's
    /// own published rules when it has some: a field the generator applies
    /// to only, as for [`Change::Generate`].
    GenerateWith(Recipe, Option<SiteRule>),
    /// The value the app made for this form and keeps under this number.
    /// The app puts it in before it composes; one that gets here is refused.
    Made(u64),
    /// Take it off the item (an edit only).
    Remove,
}

/// One field of an add or an edit.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct FieldChange {
    /// The field, or `None` for a field the person is adding by hand.
    pub field_id: Option<String>,
    /// For a field added by hand (or renaming one): its label.
    pub label: Option<String>,
    /// For a field added by hand: one of [`CUSTOM_KINDS`].
    pub kind: Option<FieldKind>,
    /// What to do.
    pub change: Change,
}

impl FieldChange {
    /// `field_id` gets `change`.
    pub fn new(field_id: &str, change: Change) -> Self {
        Self {
            field_id: Some(field_id.into()),
            label: None,
            kind: None,
            change,
        }
    }

    /// Plain text for `field_id`.
    pub fn text(field_id: &str, value: &str) -> Self {
        Self::new(field_id, Change::Set(FieldInput::Text(value.into())))
    }

    /// A secret for `field_id`, as bytes.
    pub fn secret(field_id: &str, value: &[u8]) -> Self {
        Self::new(
            field_id,
            Change::Set(FieldInput::Secret(Zeroizing::new(value.to_vec()))),
        )
    }

    /// Leave `field_id` as it is.
    pub fn keep(field_id: &str) -> Self {
        Self::new(field_id, Change::Keep)
    }

    /// A field the person adds by hand.
    pub fn custom(label: &str, kind: FieldKind, value: FieldInput) -> Self {
        Self {
            field_id: None,
            label: Some(label.into()),
            kind: Some(kind),
            change: Change::Set(value),
        }
    }
}

fn invalid(why: impl Into<String>) -> Error {
    Error::Invalid(why.into())
}

/// How a field's value is checked: its template's control, or for a field
/// outside the template, the control its stored kind implies.
fn control_for(template: Option<&FieldTemplate>, kind: FieldKind) -> Option<Control> {
    if let Some(t) = template {
        return Some(t.control);
    }
    Some(match kind {
        FieldKind::Text | FieldKind::Address => Control::Text,
        FieldKind::Hidden => Control::Secret,
        FieldKind::Url => Control::Url,
        FieldKind::Email => Control::Email,
        FieldKind::Phone => Control::Phone,
        FieldKind::Date => Control::Date,
        FieldKind::Boolean => Control::Boolean,
        FieldKind::Totp => Control::Totp,
        FieldKind::Linked => Control::Linked,
        FieldKind::Passkey | FieldKind::File => return None,
    })
}

/// Whether `text` is a link to a field (`<item id>#<field id>`), and its
/// two parts. Whether the item and field exist is the session's to check.
pub fn parse_link(text: &str) -> Option<(crate::Id, &str)> {
    let (item, field) = text.trim().split_once('#')?;
    let item = crate::Id::parse(item).ok()?;
    let ok = !field.is_empty()
        && field.len() <= 128
        && field
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b));
    ok.then_some((item, field))
}

fn is_date(text: &str, with_day: bool) -> bool {
    let parts: Vec<&str> = text.split('-').collect();
    let n = |s: &str, len: usize| s.len() == len && s.bytes().all(|b| b.is_ascii_digit());
    match parts.as_slice() {
        [y, m] if !with_day => {
            n(y, 4) && n(m, 2) && (1..=12).contains(&m.parse::<u32>().unwrap_or(0))
        }
        [y, m, d] if with_day => {
            n(y, 4)
                && n(m, 2)
                && n(d, 2)
                && (1..=12).contains(&m.parse::<u32>().unwrap_or(0))
                && (1..=31).contains(&d.parse::<u32>().unwrap_or(0))
        }
        _ => false,
    }
}

/// Checks `input` for a field of `control` and makes its stored value.
/// `None` means the value was empty: the caller decides whether that is a
/// removal or a missing required field.
fn value_of(
    control: Control,
    template: Option<&FieldTemplate>,
    label: &str,
    input: FieldInput,
    match_rule: Option<&str>,
) -> Result<Option<FieldValue>> {
    let (input, match_rule) = match input {
        FieldInput::Url { value, match_rule } => {
            if control != Control::Url {
                return Err(invalid(format!("{label} isn't a web address")));
            }
            if !MATCH_RULES.contains(&match_rule.as_str()) {
                return Err(invalid(format!(
                    "'{match_rule}' isn't a way to match a website; use one of: {}",
                    MATCH_RULES.join(", ")
                )));
            }
            (FieldInput::Text(value), Some(match_rule))
        }
        other => (other, match_rule.map(str::to_string)),
    };
    let match_rule = match_rule.as_deref();
    let text = match input {
        FieldInput::Url { .. } => unreachable!("taken apart above"),
        FieldInput::Flag(b) => {
            return if control == Control::Boolean {
                Ok(Some(FieldValue::Boolean(b)))
            } else {
                Err(invalid(format!("{label} takes text, not yes or no")))
            };
        }
        FieldInput::Secret(bytes) => {
            if !control.is_secret() {
                return Err(invalid(format!(
                    "{label} isn't a secret; send it as plain text"
                )));
            }
            let text = std::str::from_utf8(&bytes)
                .map_err(|_| invalid(format!("{label} isn't valid text")))?
                .to_string();
            if text.trim().is_empty() {
                return Ok(None);
            }
            return match control {
                Control::Totp => {
                    let uri = text.trim();
                    if uri.starts_with("otpauth://") || uri.starts_with("steam://") {
                        Ok(Some(FieldValue::Text(uri.to_string())))
                    } else {
                        Err(invalid(format!(
                            "{label} needs an otpauth:// or steam:// link"
                        )))
                    }
                }
                Control::Passkey => Err(invalid(format!(
                    "{label} is made by a passkey provider and can't be typed in"
                ))),
                _ => Ok(Some(FieldValue::Text(text))),
            };
        }
        FieldInput::Text(text) => text,
    };
    if control.is_secret() {
        return Err(invalid(format!(
            "{label} is a secret and must arrive as bytes, never as text"
        )));
    }
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let one_line = || -> Result<String> {
        if trimmed.contains('\n') {
            Err(invalid(format!("{label} is one line")))
        } else {
            Ok(trimmed.to_string())
        }
    };
    let value = match control {
        Control::Text => FieldValue::Text(one_line()?),
        Control::Multiline => FieldValue::Text(text.trim_end().to_string()),
        Control::Url => {
            let t = one_line()?;
            if t.chars().any(char::is_whitespace) {
                return Err(invalid(format!("{label} can't have spaces")));
            }
            let value = if t.contains("://") {
                t
            } else {
                format!("https://{t}")
            };
            FieldValue::Url {
                value,
                match_rule: match_rule.unwrap_or(DEFAULT_MATCH_RULE).to_string(),
            }
        }
        Control::Email => {
            let t = one_line()?;
            let ok = t
                .split_once('@')
                .is_some_and(|(a, b)| !a.is_empty() && !b.is_empty() && !b.contains('@'));
            if !ok || t.contains(' ') {
                return Err(invalid(format!(
                    "{label} doesn't look like an email address"
                )));
            }
            FieldValue::Text(t)
        }
        Control::Phone => {
            let t = one_line()?;
            let digits = t.chars().filter(char::is_ascii_digit).count();
            if digits < 3
                || !t
                    .chars()
                    .all(|c| c.is_ascii_digit() || " +-().".contains(c))
            {
                return Err(invalid(format!("{label} doesn't look like a phone number")));
            }
            FieldValue::Text(t)
        }
        Control::Number => {
            let t = one_line()?;
            if !t.bytes().all(|b| b.is_ascii_digit()) {
                return Err(invalid(format!("{label} takes digits only")));
            }
            FieldValue::Text(t)
        }
        Control::Date => {
            let t = one_line()?;
            // A field outside the template may hold a month or a year (an import).
            let loose = template.is_none()
                && (is_date(&t, false) || (t.len() == 4 && t.bytes().all(|b| b.is_ascii_digit())));
            if !is_date(&t, true) && !loose {
                return Err(invalid(format!("{label} needs a date as YYYY-MM-DD")));
            }
            FieldValue::Text(t)
        }
        Control::Month => {
            let t = one_line()?;
            if !is_date(&t, false) {
                return Err(invalid(format!("{label} needs a month as YYYY-MM")));
            }
            FieldValue::Text(t)
        }
        Control::Select => {
            let t = one_line()?;
            let options = template.map(|f| f.options).unwrap_or(&[]);
            if !options.contains(&t.as_str()) {
                return Err(invalid(format!(
                    "{label} is one of: {}",
                    options.join(", ")
                )));
            }
            FieldValue::Text(t)
        }
        Control::Linked => {
            let t = one_line()?;
            if parse_link(&t).is_none() {
                return Err(invalid(format!(
                    "{label} needs an item and one of its fields to point at"
                )));
            }
            FieldValue::Text(t)
        }
        Control::Boolean => match trimmed {
            "true" | "yes" => FieldValue::Boolean(true),
            "false" | "no" => FieldValue::Boolean(false),
            _ => return Err(invalid(format!("{label} is yes or no"))),
        },
        Control::Secret | Control::SecretMultiline | Control::Totp | Control::Passkey => {
            unreachable!("secret controls returned above")
        }
    };
    Ok(Some(value))
}

/// The rule a `Generate` uses for a field, if any: the template's, or the
/// strong default for a secret the person added by hand.
fn generator_for(template: Option<&FieldTemplate>, kind: FieldKind) -> Option<PasswordRule> {
    match template {
        Some(t) => t.generator,
        None if kind == FieldKind::Hidden => Some(PasswordRule::STRONG),
        None => None,
    }
}

fn generated(rule: PasswordRule) -> Result<FieldValue> {
    let pw = generate_password(&rule)?;
    Ok(FieldValue::Text(pw.as_str().to_string()))
}

fn generated_with(recipe: &Recipe, site: Option<&SiteRule>) -> Result<FieldValue> {
    let pw = match site {
        Some(site) => recipe.generate_for(site)?,
        None => recipe.generate()?,
    };
    Ok(FieldValue::Text(pw.as_str().to_string()))
}

fn check_title(title: &str) -> Result<String> {
    let t = title.trim();
    if t.is_empty() {
        return Err(invalid("give it a title"));
    }
    if t.contains('\n') {
        return Err(invalid("a title is one line"));
    }
    Ok(t.to_string())
}

fn custom_kind(kind: Option<FieldKind>) -> Result<FieldKind> {
    let kind = kind.ok_or_else(|| invalid("a field you add needs a kind"))?;
    if CUSTOM_KINDS.iter().any(|(k, _)| *k == kind) {
        Ok(kind)
    } else {
        Err(invalid("that kind of field can't be added by hand"))
    }
}

fn custom_label(label: Option<&str>) -> Result<String> {
    let l = label.map(str::trim).unwrap_or("");
    if l.is_empty() {
        return Err(invalid("a field you add needs a label"));
    }
    Ok(l.to_string())
}

fn next_custom_index(fields: &[PlainField]) -> usize {
    fields
        .iter()
        .filter_map(|f| f.field_id.strip_prefix("custom.")?.parse::<usize>().ok())
        .max()
        .map_or(0, |n| n + 1)
}

/// A kept value named to this crate, which holds none.
fn not_put_in(label: &str) -> Error {
    invalid(format!(
        "{label}: the password made for this form isn't here"
    ))
}

/// A new custom field from a change, numbered `custom.<n>`.
fn custom_field(change: FieldChange, n: usize) -> Result<Option<PlainField>> {
    let kind = custom_kind(change.kind)?;
    let label = custom_label(change.label.as_deref())?;
    let control = control_for(None, kind).expect("custom kinds all have a control");
    let value = match change.change {
        Change::Set(input) => value_of(control, None, &label, input, None)?,
        Change::Generate => match generator_for(None, kind) {
            Some(rule) => Some(generated(rule)?),
            None => return Err(invalid(format!("{label} can't be generated"))),
        },
        Change::GenerateWith(recipe, site) => match generator_for(None, kind) {
            Some(_) => Some(generated_with(&recipe, site.as_ref())?),
            None => return Err(invalid(format!("{label} can't be generated"))),
        },
        Change::Made(_) => return Err(not_put_in(&label)),
        Change::Keep | Change::Remove => {
            return Err(invalid(format!(
                "{label} is new; there is nothing to keep or remove"
            )));
        }
    };
    Ok(value.map(|value| PlainField::new(format!("custom.{n}"), kind, label, value)))
}

/// A field a person's template names (`tpl.<key>`), checked by its kind;
/// on an edit, one the item lacks yet.
fn template_defined(
    field_id: &str,
    label: &str,
    kind: FieldKind,
    change: Change,
) -> Result<Option<PlainField>> {
    if !CUSTOM_KINDS.iter().any(|(k, _)| *k == kind) {
        return Err(invalid(format!("{label} can't be that kind of field")));
    }
    let control = control_for(None, kind).expect("custom kinds all have a control");
    let value = match change {
        Change::Set(input) => value_of(control, None, label, input, None)?,
        Change::Generate => match generator_for(None, kind) {
            Some(rule) => Some(generated(rule)?),
            None => return Err(invalid(format!("{label} can't be generated"))),
        },
        Change::GenerateWith(recipe, site) => match generator_for(None, kind) {
            Some(_) => Some(generated_with(&recipe, site.as_ref())?),
            None => return Err(invalid(format!("{label} can't be generated"))),
        },
        Change::Made(_) => return Err(not_put_in(label)),
        Change::Keep | Change::Remove => {
            return Err(invalid(format!(
                "{label} is new; there is nothing to keep or remove"
            )));
        }
    };
    Ok(value.map(|value| PlainField::new(field_id, kind, label, value)))
}

fn missing_required(template: &Template, fields: &[PlainField]) -> Result<()> {
    for f in template.fields.iter().filter(|f| f.required) {
        if !fields.iter().any(|p| p.field_id == f.field_id) {
            return Err(invalid(format!("{} is needed", f.label)));
        }
    }
    Ok(())
}

/// Puts `title` first, the template's fields in its order, then every
/// other field in the order it came.
fn ordered(template: &Template, title: String, mut fields: Vec<PlainField>) -> Vec<PlainField> {
    let mut out = vec![PlainField::text("title", "title", &title)];
    for t in template.fields {
        if let Some(i) = fields.iter().position(|f| f.field_id == t.field_id) {
            out.push(fields.remove(i));
        }
    }
    out.extend(fields);
    out
}

/// Fills in a card's brand from its number when the person left it empty.
fn derive(kind: ItemKind, fields: &mut Vec<PlainField>) {
    if kind != ItemKind::Card || fields.iter().any(|f| f.field_id == "card.type") {
        return;
    }
    let brand = fields
        .iter()
        .find(|f| f.field_id == "card.number")
        .and_then(|f| match &f.value {
            FieldValue::Text(t) => card_brand(t),
            _ => None,
        });
    if let Some(brand) = brand {
        fields.push(PlainField::text("card.type", "Brand", brand));
    }
}

fn no_repeats(changes: &[FieldChange]) -> Result<()> {
    let mut seen = std::collections::BTreeSet::new();
    for id in changes.iter().filter_map(|c| c.field_id.as_deref()) {
        if id == "title" {
            return Err(invalid("the title is passed on its own, not as a field"));
        }
        if is_reserved(id) {
            return Err(invalid(format!(
                "'{id}' is kept by Lockdown itself and isn't changed from an editor"
            )));
        }
        if !seen.insert(id) {
            return Err(invalid(format!("'{id}' is named twice")));
        }
    }
    Ok(())
}

/// A new item of `kind`: its class and its fields. `crown_jewel` asks for
/// the crown-jewel class; a kind (or a field) that is a crown jewel by
/// default is one whatever is asked, since the class is never
/// configurable downward (02-model §3).
pub fn compose_new(
    kind: ItemKind,
    title: &str,
    crown_jewel: bool,
    changes: Vec<FieldChange>,
) -> Result<(ItemClass, Vec<PlainField>)> {
    compose_new_from(template_for(kind), title, crown_jewel, changes)
}

/// [`compose_new`] from one template, a kind's own or a variant (D231):
/// a variant's item carries its name in [`TEMPLATE_FIELD`].
pub fn compose_new_from(
    template: &Template,
    title: &str,
    crown_jewel: bool,
    changes: Vec<FieldChange>,
) -> Result<(ItemClass, Vec<PlainField>)> {
    let kind = template.kind;
    if !template.creatable {
        return Err(invalid(format!(
            "a {} isn't made by hand",
            template.name.to_lowercase()
        )));
    }
    let title = check_title(title)?;
    no_repeats(&changes)?;
    let mut fields = Vec::new();
    let mut customs = Vec::new();
    for change in changes {
        let Some(field_id) = change.field_id.clone() else {
            customs.push(change);
            continue;
        };
        let t = template.field_or_common(&field_id).ok_or_else(|| {
            invalid(format!(
                "'{field_id}' isn't a field of a {}; add it as your own field instead",
                template.name.to_lowercase()
            ))
        })?;
        let value = match change.change {
            Change::Set(input) => org_value(
                &field_id,
                value_of(t.control, Some(t), t.label, input, None)?,
            )?,
            Change::Generate => match t.generator {
                Some(rule) => Some(generated(rule)?),
                None => return Err(invalid(format!("{} can't be generated", t.label))),
            },
            Change::GenerateWith(recipe, site) => match t.generator {
                Some(_) => Some(generated_with(&recipe, site.as_ref())?),
                None => return Err(invalid(format!("{} can't be generated", t.label))),
            },
            Change::Made(_) => return Err(not_put_in(t.label)),
            Change::Keep | Change::Remove => {
                return Err(invalid(format!(
                    "a new item has nothing to keep or remove ({})",
                    t.label
                )));
            }
        };
        if let Some(value) = value {
            fields.push(PlainField::new(
                field_id.as_str(),
                t.control.storage(),
                t.label,
                value,
            ));
        }
    }
    let mut n = 0;
    for change in customs {
        if let Some(f) = custom_field(change, n)? {
            fields.push(f);
            n += 1;
        }
    }
    missing_required(template, &fields)?;
    derive(kind, &mut fields);
    ensure_org_fields(&mut fields);
    if !template.variant.is_empty() {
        fields.push(PlainField::text(
            TEMPLATE_FIELD,
            "Template",
            template.variant,
        ));
    }
    let by_default = template.crown_jewel_default() == CrownJewelDefault::Default
        || fields
            .iter()
            .any(|f| template.field(&f.field_id).is_some_and(|t| t.crown_jewel));
    let class = if crown_jewel || by_default {
        ItemClass::CrownJewel
    } else {
        ItemClass::Standard
    };
    Ok((class, ordered(template, title, fields)))
}

/// A new Custom item from a person's template `def` (the item `template_id`;
/// D232): each field the template names is `tpl.<key>` with its label and
/// kind, checked by that kind; a required one left out is refused; fields
/// of the item's own come after as `custom.<n>`.
pub fn compose_new_user(
    def: &UserTemplate,
    template_id: crate::Id,
    title: &str,
    crown_jewel: bool,
    changes: Vec<FieldChange>,
) -> Result<(ItemClass, Vec<PlainField>)> {
    let def = def.checked()?;
    let title = check_title(title)?;
    no_repeats(&changes)?;
    let mut fields = Vec::new();
    let mut rest = Vec::new();
    for change in changes {
        match change.field_id.as_deref() {
            Some(id) if id.starts_with(TEMPLATE_FIELD_PREFIX) => {
                let f = def.field(id).ok_or_else(|| {
                    invalid(format!("'{id}' isn't a field of the template {}", def.name))
                })?;
                if let Some(p) = template_defined(id, &f.label, f.kind, change.change)? {
                    fields.push(p);
                }
            }
            _ => rest.push(change),
        }
    }
    for f in def.fields.iter().filter(|f| f.required) {
        let id = UserTemplate::field_id(&f.key);
        if !fields.iter().any(|p| p.field_id == id) {
            return Err(invalid(format!("{} is needed", f.label)));
        }
    }
    // In the template's order.
    fields.sort_by_key(|p| {
        def.fields
            .iter()
            .position(|f| UserTemplate::field_id(&f.key) == p.field_id)
    });
    let (class, mut own) = compose_new(ItemKind::Custom, &title, crown_jewel, rest)?;
    // `own` is the title, the Custom template's fields (notes) and the
    // item's own fields; the template's go straight after the title.
    let tail = own.split_off(1);
    own.extend(fields);
    own.extend(tail);
    own.push(UserTemplate::marker(template_id));
    Ok((class, own))
}

/// The next version's fields for an item of `kind` that holds `existing`.
/// `title: None` keeps the title. Every existing field but the title must
/// be named in `changes` (see the module docs).
pub fn compose_edit(
    kind: ItemKind,
    existing: &[PlainField],
    title: Option<&str>,
    changes: Vec<FieldChange>,
) -> Result<Vec<PlainField>> {
    let template = template_of(kind, existing);
    no_repeats(&changes)?;
    let title = match title {
        Some(t) => check_title(t)?,
        None => existing
            .iter()
            .find(|f| f.field_id == "title")
            .and_then(|f| match &f.value {
                FieldValue::Text(t) => Some(t.clone()),
                _ => None,
            })
            .unwrap_or_default(),
    };
    // The organization fields are filed by `Vault::organize`, not drawn in
    // an editor: one the edit doesn't name is kept as it is.
    let mut changes = changes;
    for f in existing.iter().filter(|f| is_org_field(&f.field_id)) {
        if !changes
            .iter()
            .any(|c| c.field_id.as_deref() == Some(f.field_id.as_str()))
        {
            changes.push(FieldChange::keep(&f.field_id));
        }
    }
    for f in existing
        .iter()
        .filter(|f| f.field_id != "title" && !is_reserved(&f.field_id))
    {
        if !changes
            .iter()
            .any(|c| c.field_id.as_deref() == Some(f.field_id.as_str()))
        {
            return Err(invalid(format!(
                "the edit doesn't say what to do with {}; send keep to leave it as it is",
                f.label
            )));
        }
    }
    let mut fields: Vec<PlainField> = Vec::new();
    let mut customs = Vec::new();
    // Existing fields first, in their order, so an untouched item keeps its
    // shape; Lockdown's own fields ride along as they are.
    for f in existing.iter().filter(|f| f.field_id != "title") {
        if is_reserved(&f.field_id) {
            fields.push(f.clone());
            continue;
        }
        let change = changes
            .iter()
            .find(|c| c.field_id.as_deref() == Some(f.field_id.as_str()))
            .expect("checked above")
            .clone();
        let t = template.field_or_common(&f.field_id);
        let label = match (t, change.label.as_deref().map(str::trim)) {
            (None, Some(l)) if !l.is_empty() => l.to_string(),
            _ => f.label.clone(),
        };
        match change.change {
            Change::Keep => fields.push(PlainField { label, ..f.clone() }),
            Change::Remove => {
                if t.is_some_and(|t| t.required) {
                    return Err(invalid(format!(
                        "{} is needed and can't be removed",
                        f.label
                    )));
                }
            }
            Change::Set(input) => {
                let control = control_for(t, f.kind)
                    .ok_or_else(|| invalid(format!("{} can only be kept or removed", f.label)))?;
                let match_rule = match &f.value {
                    FieldValue::Url { match_rule, .. } => Some(match_rule.as_str()),
                    _ => None,
                };
                match org_value(
                    &f.field_id,
                    value_of(control, t, &label, input, match_rule)?,
                )? {
                    Some(value) => fields.push(PlainField {
                        label,
                        value,
                        ..f.clone()
                    }),
                    None if t.is_some_and(|t| t.required) => {
                        return Err(invalid(format!("{} is needed", f.label)));
                    }
                    None => {}
                }
            }
            Change::Made(_) => return Err(not_put_in(&f.label)),
            Change::Generate => {
                let rule = generator_for(t, f.kind)
                    .ok_or_else(|| invalid(format!("{} can't be generated", f.label)))?;
                fields.push(PlainField {
                    label,
                    value: generated(rule)?,
                    ..f.clone()
                });
            }
            Change::GenerateWith(recipe, site) => {
                generator_for(t, f.kind)
                    .ok_or_else(|| invalid(format!("{} can't be generated", f.label)))?;
                fields.push(PlainField {
                    label,
                    value: generated_with(&recipe, site.as_ref())?,
                    ..f.clone()
                });
            }
        }
    }
    // Then what the edit adds: template fields the item lacked, and fields by hand.
    for change in changes {
        let Some(field_id) = change.field_id.clone() else {
            customs.push(change);
            continue;
        };
        if existing.iter().any(|f| f.field_id == field_id) {
            continue;
        }
        // A field a person's template names that this item lacks yet.
        if field_id.starts_with(TEMPLATE_FIELD_PREFIX) && kind == ItemKind::Custom {
            let (Some(label), Some(fkind)) = (change.label.as_deref(), change.kind) else {
                return Err(invalid(format!(
                    "'{field_id}' needs its template's label and kind"
                )));
            };
            let label = custom_label(Some(label))?;
            if let Some(p) = template_defined(&field_id, &label, fkind, change.change)? {
                fields.push(p);
            }
            continue;
        }
        let t = template
            .field_or_common(&field_id)
            .ok_or_else(|| invalid(format!("there is no field '{field_id}' on this item")))?;
        let value = match change.change {
            Change::Made(_) => return Err(not_put_in(t.label)),
            Change::Set(input) => org_value(
                &field_id,
                value_of(t.control, Some(t), t.label, input, None)?,
            )?,
            Change::Generate => match t.generator {
                Some(rule) => Some(generated(rule)?),
                None => return Err(invalid(format!("{} can't be generated", t.label))),
            },
            Change::GenerateWith(recipe, site) => match t.generator {
                Some(_) => Some(generated_with(&recipe, site.as_ref())?),
                None => return Err(invalid(format!("{} can't be generated", t.label))),
            },
            Change::Keep | Change::Remove => {
                return Err(invalid(format!(
                    "this item has no {} to keep or remove",
                    t.label
                )));
            }
        };
        if let Some(value) = value {
            fields.push(PlainField::new(
                field_id.as_str(),
                t.control.storage(),
                t.label,
                value,
            ));
        }
    }
    let mut n = next_custom_index(existing);
    for change in customs {
        if let Some(f) = custom_field(change, n)? {
            fields.push(f);
            n += 1;
        }
    }
    missing_required(template, &fields)?;
    derive(kind, &mut fields);
    ensure_org_fields(&mut fields);
    Ok(ordered(template, title, fields))
}

/// The stored value of an organization field, checked: tags normalized one
/// per line (`crate::organization::normalize_tags`), a folder an id. Any
/// other field passes through.
fn org_value(field_id: &str, value: Option<FieldValue>) -> Result<Option<FieldValue>> {
    let text = match &value {
        Some(FieldValue::Text(t)) if field_id == ORG_TAGS || field_id == ORG_FOLDER => t,
        _ => return Ok(value),
    };
    if field_id == ORG_TAGS {
        let tags: Vec<&str> = text.lines().collect();
        let tags = normalize_tags(&tags)?;
        return Ok((!tags.is_empty()).then(|| FieldValue::Text(tags.join("\n"))));
    }
    crate::Id::parse(text.trim()).map_err(|_| invalid("that isn't a folder of this vault"))?;
    Ok(Some(FieldValue::Text(text.trim().to_string())))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text_of(fields: &[PlainField], id: &str) -> Option<String> {
        fields
            .iter()
            .find(|f| f.field_id == id)
            .map(|f| match &f.value {
                FieldValue::Text(t) => t.clone(),
                FieldValue::Url { value, .. } => value.clone(),
                FieldValue::Boolean(b) => b.to_string(),
                other => format!("{other:?}"),
            })
    }

    /// The field ids, leaving out the three organization fields every
    /// composed item carries (tested on their own below).
    fn ids(fields: &[PlainField]) -> Vec<&str> {
        fields
            .iter()
            .map(|f| f.field_id.as_str())
            .filter(|id| !is_org_field(id))
            .collect()
    }

    #[test]
    fn a_login_takes_several_websites_each_with_its_match_rule() {
        let url = |id: &str, value: &str, rule: &str| {
            FieldChange::new(
                id,
                Change::Set(FieldInput::Url {
                    value: value.into(),
                    match_rule: rule.into(),
                }),
            )
        };
        let (_, fields) = compose_new(
            ItemKind::Login,
            "Shop",
            false,
            vec![
                url("url.0", "shop.example.com", "base_domain"),
                FieldChange::text("url.1", "https://checkout.example.net"),
                url("url.2", "https://old.example.org/login", "never"),
                FieldChange::text("sign_in_method", "Another account"),
                FieldChange::text("sign_in_provider", "Google"),
            ],
        )
        .unwrap();
        let rule = |fields: &[PlainField], id: &str| {
            fields
                .iter()
                .find(|f| f.field_id == id)
                .map(|f| match &f.value {
                    FieldValue::Url { value, match_rule } => (value.clone(), match_rule.clone()),
                    other => panic!("{other:?}"),
                })
        };
        assert_eq!(
            rule(&fields, "url.0").unwrap(),
            ("https://shop.example.com".into(), "base_domain".into())
        );
        assert_eq!(rule(&fields, "url.1").unwrap().1, DEFAULT_MATCH_RULE);
        assert_eq!(rule(&fields, "url.2").unwrap().1, "never");
        assert_eq!(
            text_of(&fields, "sign_in_method").unwrap(),
            "Another account"
        );
        assert!(
            compose_new(
                ItemKind::Login,
                "x",
                false,
                vec![url("url.0", "a.example", "anywhere")]
            )
            .is_err(),
            "an unknown rule is refused"
        );
        assert!(
            compose_new(
                ItemKind::Login,
                "x",
                false,
                vec![FieldChange::text("sign_in_method", "Telepathy")]
            )
            .is_err()
        );
        assert!(
            compose_new(
                ItemKind::Note,
                "x",
                false,
                vec![url("body", "a.example", "never")]
            )
            .is_err(),
            "only a web address takes a rule"
        );

        // An edit changes one rule, keeps another's, drops a third and adds a fourth.
        let edited = compose_edit(
            ItemKind::Login,
            &fields,
            None,
            vec![
                url("url.0", "shop.example.com", "exact_host"),
                FieldChange::text("url.1", "https://checkout.example.net/pay"),
                FieldChange::new("url.2", Change::Remove),
                FieldChange::text("url.3", "https://m.example.com"),
                FieldChange::keep("sign_in_method"),
                FieldChange::keep("sign_in_provider"),
            ],
        )
        .unwrap();
        assert_eq!(rule(&edited, "url.0").unwrap().1, "exact_host");
        assert_eq!(
            rule(&edited, "url.1").unwrap(),
            (
                "https://checkout.example.net/pay".into(),
                DEFAULT_MATCH_RULE.into()
            )
        );
        assert!(rule(&edited, "url.2").is_none());
        assert_eq!(rule(&edited, "url.3").unwrap().0, "https://m.example.com");
    }

    #[test]
    fn every_composed_item_carries_its_organization_and_an_edit_keeps_it() {
        let folder = crate::Id::new();
        let (_, fields) = compose_new(
            ItemKind::Note,
            "Plans",
            false,
            vec![
                FieldChange::text("body", "x"),
                FieldChange::text(ORG_TAGS, "work / clients\nfamily\nFamily"),
                FieldChange::text(ORG_FOLDER, &folder.to_string()),
                FieldChange::new(
                    crate::organization::ORG_FAVOURITE,
                    Change::Set(FieldInput::Flag(true)),
                ),
            ],
        )
        .unwrap();
        let org = crate::Organization::of(&fields);
        assert_eq!(org.folder, Some(folder));
        assert_eq!(
            org.tags,
            vec!["family".to_string(), "work/clients".to_string()]
        );
        assert!(org.favourite);
        // A bare item gets the three fields too, empty.
        let (_, bare) = compose_new(ItemKind::Note, "Bare", false, vec![]).unwrap();
        assert_eq!(bare.iter().filter(|f| is_org_field(&f.field_id)).count(), 3);
        assert_eq!(
            crate::Organization::of(&bare),
            crate::Organization::default()
        );
        // An editor that never heard of them leaves them as they were.
        let edited = compose_edit(
            ItemKind::Note,
            &fields,
            Some("Plans 2"),
            vec![FieldChange::text("body", "y")],
        )
        .unwrap();
        assert_eq!(crate::Organization::of(&edited), org);
        // A folder that isn't an id, and a tag with an empty part, are refused.
        assert!(
            compose_new(
                ItemKind::Note,
                "x",
                false,
                vec![FieldChange::text(ORG_FOLDER, "Work")]
            )
            .is_err()
        );
        assert!(
            compose_new(
                ItemKind::Note,
                "x",
                false,
                vec![FieldChange::text(ORG_TAGS, "a//b")]
            )
            .is_err()
        );
    }

    #[test]
    fn a_wifi_network_is_checked_and_ordered_by_its_template() {
        let (class, fields) = compose_new(
            ItemKind::WiFi,
            " Home ",
            false,
            vec![
                FieldChange::new("wifi.hidden", Change::Set(FieldInput::Flag(true))),
                FieldChange::text("wifi.security", "WPA3"),
                FieldChange::new("wifi.passphrase", Change::Generate),
                FieldChange::text("wifi.ssid", "home-net"),
                FieldChange::text("notes", ""),
            ],
        )
        .unwrap();
        assert_eq!(class, ItemClass::Standard);
        assert_eq!(
            ids(&fields),
            [
                "title",
                "wifi.ssid",
                "wifi.passphrase",
                "wifi.security",
                "wifi.hidden"
            ],
            "template order; the empty note is left out"
        );
        assert_eq!(text_of(&fields, "title").unwrap(), "Home");
        let pw = text_of(&fields, "wifi.passphrase").unwrap();
        assert_eq!(pw.len(), 20, "the readable rule");
        assert_eq!(fields[2].kind, FieldKind::Hidden);
        assert_eq!(fields[4].value, FieldValue::Boolean(true));

        let bad = |change: FieldChange| {
            compose_new(
                ItemKind::WiFi,
                "x",
                false,
                vec![FieldChange::text("wifi.ssid", "n"), change],
            )
            .unwrap_err()
            .to_string()
        };
        assert!(bad(FieldChange::text("wifi.security", "Strong")).contains("one of"));
        assert!(
            bad(FieldChange::text("wifi.passphrase", "plain")).contains("must arrive as bytes")
        );
        assert!(
            bad(FieldChange::secret("wifi.ssid2", b"x"))
                .contains("isn't a field of a wi-fi network")
        );
        assert!(bad(FieldChange::keep("notes")).contains("nothing to keep"));
        assert!(
            bad(FieldChange::new("wifi.security", Change::Generate)).contains("can't be generated")
        );
        assert!(
            compose_new(ItemKind::WiFi, "x", false, vec![])
                .unwrap_err()
                .to_string()
                .contains("Network name is needed")
        );
        assert!(
            compose_new(ItemKind::WiFi, "  ", false, vec![])
                .unwrap_err()
                .to_string()
                .contains("title")
        );
    }

    #[test]
    fn the_wallet_is_a_crown_jewel_whatever_is_asked_and_others_may_opt_in() {
        let (class, _) = compose_new(
            ItemKind::CryptoWallet,
            "Cold wallet",
            false,
            vec![FieldChange::secret("seed", b"abandon ability able about above absent absorb abstract absurd abuse access accident")],
        )
        .unwrap();
        assert_eq!(class, ItemClass::CrownJewel, "never configurable downward");
        let (class, _) = compose_new(
            ItemKind::Note,
            "Plans",
            true,
            vec![FieldChange::text("body", "# hi")],
        )
        .unwrap();
        assert_eq!(class, ItemClass::CrownJewel, "a person may opt in");
        let (class, _) = compose_new(ItemKind::Note, "Plans", false, vec![]).unwrap();
        assert_eq!(class, ItemClass::Standard);
        assert!(
            compose_new(ItemKind::Passkey, "x", false, vec![]).is_err(),
            "made by a provider"
        );
        assert!(
            compose_new(ItemKind::Consent, "x", false, vec![]).is_err(),
            "the app's own"
        );
    }

    #[test]
    fn values_are_checked_by_control() {
        let card = |c: FieldChange| {
            compose_new(
                ItemKind::Card,
                "Card",
                false,
                vec![
                    FieldChange::secret("card.number", b"4111 1111 1111 1111"),
                    c,
                ],
            )
        };
        let ok = card(FieldChange::text("card.expiry", "2027-09")).unwrap().1;
        assert_eq!(
            text_of(&ok, "card.type").unwrap(),
            "Visa",
            "the brand is worked out"
        );
        assert!(card(FieldChange::text("card.expiry", "09/27")).is_err());
        let own_brand = card(FieldChange::text("card.type", "Store card"))
            .unwrap()
            .1;
        assert_eq!(text_of(&own_brand, "card.type").unwrap(), "Store card");

        let server = |c: FieldChange| {
            compose_new(
                ItemKind::Server,
                "box",
                false,
                vec![FieldChange::text("server.host", "10.0.0.2"), c],
            )
        };
        assert!(server(FieldChange::text("server.port", "22")).is_ok());
        assert!(server(FieldChange::text("server.port", "twenty-two")).is_err());
        let url = server(FieldChange::text("server.admin", "admin.example.com"))
            .unwrap()
            .1;
        assert_eq!(
            text_of(&url, "server.admin").unwrap(),
            "https://admin.example.com"
        );
        assert!(server(FieldChange::text("server.admin", "a b")).is_err());

        let doc = |c: FieldChange| compose_new(ItemKind::Document, "Passport", false, vec![c]);
        assert!(doc(FieldChange::text("expires_at", "2030-01-31")).is_ok());
        assert!(doc(FieldChange::text("expires_at", "2030-13-01")).is_err());
        assert!(doc(FieldChange::text("expires_at", "next year")).is_err());

        let id = |c: FieldChange| compose_new(ItemKind::Identity, "Me", false, vec![c]);
        assert!(id(FieldChange::text("identity.email", "me@example.com")).is_ok());
        assert!(id(FieldChange::text("identity.email", "me at example")).is_err());
        assert!(id(FieldChange::text("address.tel", "+1 (555) 010-0199")).is_ok());
        assert!(id(FieldChange::text("address.tel", "call me")).is_err());
        assert!(id(FieldChange::text("name.given", "two\nlines")).is_err());

        let code = |uri: &[u8]| {
            compose_new(
                ItemKind::Code,
                "x",
                false,
                vec![FieldChange::secret("code.0", uri)],
            )
        };
        assert!(code(b"otpauth://totp/x?secret=GEZDGNBV").is_ok());
        assert!(
            code(b"GEZDGNBV").is_err(),
            "the session turns a bare secret into a link first"
        );
    }

    #[test]
    fn fields_by_hand_are_numbered_and_kinds_are_limited() {
        let (_, fields) = compose_new(
            ItemKind::Custom,
            "Locker",
            false,
            vec![
                FieldChange::custom(
                    "Combination",
                    FieldKind::Hidden,
                    FieldInput::Secret(Zeroizing::new(b"12-34-56".to_vec())),
                ),
                FieldChange::custom("Floor", FieldKind::Text, FieldInput::Text("3".into())),
            ],
        )
        .unwrap();
        assert_eq!(ids(&fields), ["title", "custom.0", "custom.1"]);
        assert_eq!(fields[1].label, "Combination");
        assert_eq!(fields[1].kind, FieldKind::Hidden);
        let refused = compose_new(
            ItemKind::Custom,
            "x",
            false,
            vec![FieldChange::custom(
                "Key",
                FieldKind::Passkey,
                FieldInput::Text("x".into()),
            )],
        );
        assert!(
            refused
                .unwrap_err()
                .to_string()
                .contains("can't be added by hand")
        );
        let unlabelled = compose_new(
            ItemKind::Custom,
            "x",
            false,
            vec![FieldChange::custom(
                " ",
                FieldKind::Text,
                FieldInput::Text("x".into()),
            )],
        );
        assert!(unlabelled.unwrap_err().to_string().contains("label"));
    }

    fn login() -> Vec<PlainField> {
        compose_new(
            ItemKind::Login,
            "Example",
            false,
            vec![
                FieldChange::text("user", "me"),
                FieldChange::secret("pw", b"hunter2"),
                FieldChange::text("url.0", "https://example.com"),
                FieldChange::custom(
                    "PIN",
                    FieldKind::Hidden,
                    FieldInput::Secret(Zeroizing::new(b"0000".to_vec())),
                ),
            ],
        )
        .unwrap()
        .1
    }

    #[test]
    fn an_edit_keeps_untouched_secrets_without_their_bytes() {
        let before = login();
        let after = compose_edit(
            ItemKind::Login,
            &before,
            Some("Example (work)"),
            vec![
                FieldChange::text("user", "me@work"),
                FieldChange::keep("pw"),
                FieldChange::keep("url.0"),
                FieldChange {
                    label: Some("Door PIN".into()),
                    ..FieldChange::keep("custom.0")
                },
                FieldChange::text("notes", "rotated in May"),
                FieldChange::custom(
                    "Recovery email",
                    FieldKind::Email,
                    FieldInput::Text("me@example.org".into()),
                ),
            ],
        )
        .unwrap();
        assert_eq!(text_of(&after, "title").unwrap(), "Example (work)");
        assert_eq!(
            text_of(&after, "pw").unwrap(),
            "hunter2",
            "kept without being sent"
        );
        assert_eq!(text_of(&after, "user").unwrap(), "me@work");
        let pin = after.iter().find(|f| f.field_id == "custom.0").unwrap();
        assert_eq!(pin.label, "Door PIN");
        assert_eq!(pin.value, FieldValue::Text("0000".into()));
        assert_eq!(
            ids(&after),
            [
                "title", "user", "pw", "url.0", "notes", "custom.0", "custom.1"
            ]
        );
        let url = after.iter().find(|f| f.field_id == "url.0").unwrap();
        assert!(
            matches!(&url.value, FieldValue::Url { match_rule, .. } if match_rule == DEFAULT_MATCH_RULE)
        );
    }

    #[test]
    fn an_edit_must_name_every_field_and_can_generate_and_remove() {
        let before = login();
        let forgot = compose_edit(
            ItemKind::Login,
            &before,
            None,
            vec![
                FieldChange::keep("user"),
                FieldChange::keep("url.0"),
                FieldChange::keep("custom.0"),
            ],
        );
        assert!(
            forgot
                .unwrap_err()
                .to_string()
                .contains("doesn't say what to do with Password"),
            "a field left out is refused, never dropped"
        );
        let after = compose_edit(
            ItemKind::Login,
            &before,
            None,
            vec![
                FieldChange::keep("user"),
                FieldChange::new("pw", Change::Generate),
                FieldChange::new("url.0", Change::Remove),
                FieldChange::new("custom.0", Change::Generate),
            ],
        )
        .unwrap();
        assert_eq!(
            text_of(&after, "title").unwrap(),
            "Example",
            "None keeps the title"
        );
        assert!(after.iter().all(|f| f.field_id != "url.0"));
        let pw = text_of(&after, "pw").unwrap();
        assert_eq!(pw.len(), 20);
        assert_ne!(pw, "hunter2");
        assert_ne!(
            text_of(&after, "custom.0").unwrap(),
            "0000",
            "a secret of your own takes the strong rule"
        );

        let wifi = compose_new(
            ItemKind::WiFi,
            "Home",
            false,
            vec![FieldChange::text("wifi.ssid", "net")],
        )
        .unwrap()
        .1;
        let removed = compose_edit(
            ItemKind::WiFi,
            &wifi,
            None,
            vec![FieldChange::new("wifi.ssid", Change::Remove)],
        );
        assert!(
            removed
                .unwrap_err()
                .to_string()
                .contains("can't be removed")
        );
        let emptied = compose_edit(
            ItemKind::WiFi,
            &wifi,
            None,
            vec![FieldChange::text("wifi.ssid", " ")],
        );
        assert!(emptied.unwrap_err().to_string().contains("is needed"));
        let ghost = compose_edit(
            ItemKind::WiFi,
            &wifi,
            None,
            vec![
                FieldChange::keep("wifi.ssid"),
                FieldChange::keep("wifi.passphrase"),
            ],
        );
        assert!(
            ghost
                .unwrap_err()
                .to_string()
                .contains("no Password to keep")
        );
        let twice = compose_edit(
            ItemKind::WiFi,
            &wifi,
            None,
            vec![
                FieldChange::keep("wifi.ssid"),
                FieldChange::keep("wifi.ssid"),
            ],
        );
        assert!(twice.unwrap_err().to_string().contains("named twice"));
    }

    #[test]
    fn fields_outside_the_template_are_kept_or_checked_by_their_kind() {
        // An imported login: a second website and passkey material the template doesn't list.
        let mut before = login();
        before.push(PlainField::url(
            "url.1",
            "https://m.example.com",
            "base_domain",
        ));
        before.push(PlainField::new(
            "passkey.0.key",
            FieldKind::Passkey,
            "private key",
            FieldValue::Bytes(vec![1, 2, 3]),
        ));
        let mut changes = vec![
            FieldChange::keep("user"),
            FieldChange::keep("pw"),
            FieldChange::keep("url.0"),
            FieldChange::keep("custom.0"),
            FieldChange::text("url.1", "https://mobile.example.com"),
            FieldChange::keep("passkey.0.key"),
        ];
        let after = compose_edit(ItemKind::Login, &before, None, changes.clone()).unwrap();
        let url1 = after.iter().find(|f| f.field_id == "url.1").unwrap();
        assert_eq!(
            url1.value,
            FieldValue::Url {
                value: "https://mobile.example.com".into(),
                match_rule: "base_domain".into()
            },
            "an address keeps its match rule"
        );
        assert!(
            after
                .iter()
                .any(|f| f.field_id == "passkey.0.key"
                    && f.value == FieldValue::Bytes(vec![1, 2, 3]))
        );
        changes[5] = FieldChange::secret("passkey.0.key", b"x");
        assert!(
            compose_edit(ItemKind::Login, &before, None, changes)
                .unwrap_err()
                .to_string()
                .contains("only be kept or removed")
        );
    }

    #[test]
    fn an_edit_keeps_the_apps_own_fields_without_naming_them() {
        let existing = vec![
            PlainField::text("title", "title", "Cold"),
            PlainField::hidden("seed", "Recovery phrase", "abandon ability"),
            PlainField::new(
                crate::EXPORT_OPT_IN,
                FieldKind::Boolean,
                "Included in exports and backups",
                FieldValue::Boolean(true),
            ),
        ];
        let fields = compose_edit(
            ItemKind::CryptoWallet,
            &existing,
            Some("Cold wallet"),
            vec![FieldChange::keep("seed")],
        )
        .unwrap();
        assert!(crate::export_opted_in(&fields), "kept, unnamed");
        assert!(ids(&fields).contains(&crate::EXPORT_OPT_IN));
        let err = compose_edit(
            ItemKind::CryptoWallet,
            &existing,
            None,
            vec![
                FieldChange::keep("seed"),
                FieldChange::new(crate::EXPORT_OPT_IN, Change::Set(FieldInput::Flag(false))),
            ],
        )
        .unwrap_err();
        assert!(err.to_string().contains("kept by Lockdown"), "{err}");
    }

    #[test]
    fn lockdowns_own_fields_ride_along_and_cannot_be_named() {
        let (_, mut before) = compose_new(
            ItemKind::Login,
            "Example",
            false,
            vec![
                FieldChange::text("user", "me"),
                FieldChange::secret("pw", b"hunter2"),
            ],
        )
        .unwrap();
        before.push(PlainField::text(
            "lockdown.security",
            "Security review",
            r#"{"weak":{"until":null}}"#,
        ));
        // An edit that names only the person's fields keeps Lockdown's own.
        let after = compose_edit(
            ItemKind::Login,
            &before,
            Some("Example"),
            vec![FieldChange::text("user", "me2"), FieldChange::keep("pw")],
        )
        .unwrap();
        assert_eq!(
            text_of(&after, "lockdown.security").as_deref(),
            Some(r#"{"weak":{"until":null}}"#)
        );
        assert_eq!(text_of(&after, "user").as_deref(), Some("me2"));
        // Naming it, in an edit or an add, is refused.
        for change in [
            FieldChange::keep("lockdown.security"),
            FieldChange::text("lockdown.security", "{}"),
        ] {
            let err = compose_edit(
                ItemKind::Login,
                &before,
                None,
                vec![FieldChange::keep("user"), FieldChange::keep("pw"), change],
            )
            .unwrap_err();
            assert!(err.to_string().contains("kept by Lockdown"), "{err}");
        }
        assert!(
            compose_new(
                ItemKind::Login,
                "x",
                false,
                vec![FieldChange::text("lockdown.security", "{}")]
            )
            .is_err()
        );
        assert!(is_reserved("lockdown.security") && !is_reserved("custom.0"));
    }

    #[test]
    fn a_variant_is_checked_by_its_own_fields_and_named_on_the_item() {
        let passport = crate::template::template_named("identity/passport").unwrap();
        let (class, fields) = compose_new_from(
            passport,
            "My passport",
            false,
            vec![
                FieldChange::secret("passport.number", b"X1234567"),
                FieldChange::text("passport.sex", "X"),
                FieldChange::text("expires_at", "2034-05-01"),
                FieldChange::text("name.family", "Sands"),
            ],
        )
        .unwrap();
        assert_eq!(class, ItemClass::Standard);
        assert_eq!(
            text_of(&fields, TEMPLATE_FIELD).as_deref(),
            Some("passport")
        );
        assert_eq!(
            ids(&fields),
            vec![
                "title",
                "passport.number",
                "expires_at",
                "name.family",
                "passport.sex",
                TEMPLATE_FIELD
            ]
        );
        // The variant's own rules: its required field, its choices.
        assert!(compose_new_from(passport, "x", false, vec![]).is_err());
        assert!(
            compose_new_from(
                passport,
                "x",
                false,
                vec![
                    FieldChange::secret("passport.number", b"1"),
                    FieldChange::text("passport.sex", "Other")
                ]
            )
            .is_err()
        );
        // A field of the kind's own template isn't one of the variant's.
        assert!(
            compose_new_from(
                passport,
                "x",
                false,
                vec![
                    FieldChange::secret("passport.number", b"1"),
                    FieldChange::text("address.city", "Leeds")
                ]
            )
            .is_err()
        );
        // An edit keeps the marker without naming it and checks by the variant.
        let after = compose_edit(
            ItemKind::Identity,
            &fields,
            None,
            vec![
                FieldChange::keep("passport.number"),
                FieldChange::keep("expires_at"),
                FieldChange::keep("name.family"),
                FieldChange::text("passport.sex", "Female"),
                FieldChange::text("passport.birth_place", "York"),
            ],
        )
        .unwrap();
        assert_eq!(text_of(&after, TEMPLATE_FIELD).as_deref(), Some("passport"));
        assert_eq!(
            text_of(&after, "passport.birth_place").as_deref(),
            Some("York")
        );
        // The recovery-codes variant is a crown jewel by its field.
        let codes = crate::template::template_named("document/recovery-codes").unwrap();
        let (class, _) = compose_new_from(
            codes,
            "GitHub recovery",
            false,
            vec![FieldChange::secret(
                "recovery_codes",
                b"abcd-1234\nefgh-5678",
            )],
        )
        .unwrap();
        assert_eq!(class, ItemClass::CrownJewel);
    }

    fn gym() -> UserTemplate {
        UserTemplate {
            name: "Gym locker".into(),
            summary: String::new(),
            icon: String::new(),
            fields: vec![
                crate::user_template::UserField {
                    key: "locker".into(),
                    label: "Locker".into(),
                    kind: FieldKind::Text,
                    required: true,
                    hint: String::new(),
                    section: String::new(),
                },
                crate::user_template::UserField {
                    key: "combo".into(),
                    label: "Combination".into(),
                    kind: FieldKind::Hidden,
                    required: false,
                    hint: String::new(),
                    section: String::new(),
                },
                crate::user_template::UserField {
                    key: "joined".into(),
                    label: "Joined".into(),
                    kind: FieldKind::Date,
                    required: false,
                    hint: String::new(),
                    section: String::new(),
                },
            ],
        }
    }

    #[test]
    fn an_item_from_a_persons_template_takes_its_fields_and_kinds() {
        let tid = crate::Id::new();
        let (class, fields) = compose_new_user(
            &gym(),
            tid,
            "Leisure centre",
            false,
            vec![
                FieldChange::text("tpl.joined", "2025-01-02"),
                FieldChange::new("tpl.combo", Change::Generate),
                FieldChange::text("tpl.locker", "41"),
                FieldChange::custom(
                    "Opening hours",
                    FieldKind::Text,
                    FieldInput::Text("6 to 10".into()),
                ),
            ],
        )
        .unwrap();
        assert_eq!(class, ItemClass::Standard);
        assert_eq!(
            ids(&fields),
            vec![
                "title",
                "tpl.locker",
                "tpl.combo",
                "tpl.joined",
                "custom.0",
                TEMPLATE_FIELD
            ]
        );
        let combo = fields.iter().find(|f| f.field_id == "tpl.combo").unwrap();
        assert_eq!(
            (combo.kind, combo.label.as_str()),
            (FieldKind::Hidden, "Combination")
        );
        assert_eq!(text_of(&fields, "tpl.combo").unwrap().len(), 20);
        assert_eq!(
            text_of(&fields, TEMPLATE_FIELD),
            Some(format!("user:{tid}"))
        );
        // Checked by the template's kinds; required ones needed; unknown refused.
        for bad in [
            vec![FieldChange::text("tpl.joined", "soon")],
            vec![FieldChange::secret("tpl.locker", b"41")],
            vec![
                FieldChange::text("tpl.locker", "41"),
                FieldChange::text("tpl.nope", "x"),
            ],
        ] {
            assert!(compose_new_user(&gym(), tid, "x", false, bad).is_err());
        }
        // An edit treats them as fields of the item's own kinds, and may
        // add one the item lacks with its template's label and kind.
        let mut keep: Vec<FieldChange> = fields
            .iter()
            .filter(|f| f.field_id != "title")
            .map(|f| FieldChange::keep(&f.field_id))
            .filter(|c| !is_reserved(c.field_id.as_deref().unwrap()))
            .collect();
        keep.retain(|c| c.field_id.as_deref() != Some("tpl.joined"));
        keep.push(FieldChange::new("tpl.joined", Change::Remove));
        let after = compose_edit(ItemKind::Custom, &fields, None, keep.clone()).unwrap();
        assert!(text_of(&after, "tpl.joined").is_none());
        let mut add = keep;
        add.retain(|c| c.field_id.as_deref() != Some("tpl.joined"));
        let add_back = FieldChange {
            field_id: Some("tpl.joined".into()),
            label: Some("Joined".into()),
            kind: Some(FieldKind::Date),
            change: Change::Set(FieldInput::Text("2025-02-03".into())),
        };
        let again = compose_edit(ItemKind::Custom, &after, None, {
            let mut v: Vec<FieldChange> = add
                .into_iter()
                .filter(|c| c.field_id.as_deref() != Some("tpl.joined"))
                .collect();
            v.push(add_back);
            v
        })
        .unwrap();
        assert_eq!(text_of(&again, "tpl.joined").as_deref(), Some("2025-02-03"));
    }

    #[test]
    fn a_code_and_a_link_are_fields_of_your_own() {
        let target = crate::Id::new();
        let (_, fields) = compose_new(
            ItemKind::Custom,
            "Building",
            false,
            vec![
                FieldChange::custom(
                    "Door code",
                    FieldKind::Totp,
                    FieldInput::Secret(Zeroizing::new(
                        b"otpauth://totp/Door?secret=GEZDGNBVGY3TQOJQ".to_vec(),
                    )),
                ),
                FieldChange::custom(
                    "Wi-Fi password",
                    FieldKind::Linked,
                    FieldInput::Text(format!("{target}#wifi.passphrase")),
                ),
            ],
        )
        .unwrap();
        let code = fields.iter().find(|f| f.field_id == "custom.0").unwrap();
        assert_eq!(code.kind, FieldKind::Totp);
        let link = fields.iter().find(|f| f.field_id == "custom.1").unwrap();
        assert_eq!(link.kind, FieldKind::Linked);
        assert_eq!(
            parse_link(&text_of(&fields, "custom.1").unwrap()),
            Some((target, "wifi.passphrase"))
        );
        // A code arrives as bytes only, and as a link the codes crate reads.
        for bad in [
            FieldChange::custom(
                "Code",
                FieldKind::Totp,
                FieldInput::Text("otpauth://x".into()),
            ),
            FieldChange::custom(
                "Code",
                FieldKind::Totp,
                FieldInput::Secret(Zeroizing::new(b"not a link".to_vec())),
            ),
            FieldChange::custom(
                "Link",
                FieldKind::Linked,
                FieldInput::Text("nowhere".into()),
            ),
            FieldChange::custom(
                "Link",
                FieldKind::Linked,
                FieldInput::Text(format!("{target}#bad field")),
            ),
        ] {
            assert!(compose_new(ItemKind::Custom, "x", false, vec![bad]).is_err());
        }
        assert!(parse_link("not-an-id#pw").is_none());
        assert!(parse_link(&format!("{target}#")).is_none());
    }

    #[test]
    fn generate_with_options_and_a_sites_rule() {
        let words = Change::GenerateWith(lockdown_crypto::generator::Recipe::words(4), None);
        let (_, fields) = compose_new(
            ItemKind::Login,
            "x",
            false,
            vec![FieldChange::new("pw", words.clone())],
        )
        .unwrap();
        assert!(text_of(&fields, "pw").unwrap().split('-').count() >= 4);
        let site = SiteRule::parse("minlength: 6; maxlength: 6; required: digit;").unwrap();
        let (_, fields) = compose_new(
            ItemKind::Login,
            "x",
            false,
            vec![FieldChange::new(
                "pw",
                Change::GenerateWith(PasswordRule::STRONG.into(), Some(site)),
            )],
        )
        .unwrap();
        let pw = text_of(&fields, "pw").unwrap();
        assert_eq!(pw.len(), 6);
        assert!(pw.bytes().all(|b| b.is_ascii_digit()));
        // Only where the generator applies.
        assert!(
            compose_new(
                ItemKind::Login,
                "x",
                false,
                vec![FieldChange::new("user", words)]
            )
            .is_err()
        );
    }
}

//! A password made while a form is open, before it is saved (D1058). The
//! core makes it and keeps it; the shell gets a number for it. The value
//! crosses to the shell only when the person asks to see it or copy it, as
//! for a saved one (D112), and a save names the number, never the value.
//!
//! What is kept here is wiped when it is saved, dropped, pushed out by newer
//! ones, or when the vault locks. Nothing of it is written anywhere.

use std::time::Instant;

use lockdown_crypto::generator::Recipe;
use lockdown_vault::{Change, FieldChange, FieldInput};
use zeroize::Zeroizing;

use crate::session::depth::site_rule_of;
use crate::{App, AppError, AppResult, Core, Made, Revealed};

/// How many are kept at once. A form has one or two; the oldest goes first.
const KEPT: usize = 8;

/// What a form's password is refused with once it is gone (the vault locked
/// since): never another one in its place, which the person hasn't seen.
const GONE: &str = "The password made here is gone. Generate a new one.";

/// The values kept for open forms.
#[derive(Default)]
pub(crate) struct MadeValues {
    last: u64,
    kept: Vec<(u64, Zeroizing<String>)>,
}

impl MadeValues {
    fn keep(&mut self, value: Zeroizing<String>) -> u64 {
        // Numbers are never used twice, also not after a lock: a form left
        // open can't name another form's value.
        self.last += 1;
        if self.kept.len() == KEPT {
            self.kept.remove(0);
        }
        self.kept.push((self.last, value));
        self.last
    }

    fn get(&self, made: u64) -> AppResult<&Zeroizing<String>> {
        self.kept
            .iter()
            .find(|(n, _)| *n == made)
            .map(|(_, v)| v)
            .ok_or_else(|| AppError::refused(GONE))
    }

    fn drop_one(&mut self, made: u64) {
        self.kept.retain(|(n, _)| *n != made);
    }

    /// Wipes every value (the vault locked).
    pub(crate) fn forget(&mut self) {
        self.kept.clear();
    }

    /// Puts the kept values into the changes that name them, and says which
    /// numbers those were, to drop once the save worked.
    fn fill(&self, changes: &mut [FieldChange]) -> AppResult<Vec<u64>> {
        let mut used = Vec::new();
        for c in changes {
            if let Change::Made(made) = c.change {
                let value = self.get(made)?;
                c.change = Change::Set(FieldInput::Secret(Zeroizing::new(
                    value.as_bytes().to_vec(),
                )));
                used.push(made);
            }
        }
        Ok(used)
    }
}

impl Core {
    /// Runs a save whose changes may name values made for its form. They
    /// are dropped once it worked, and kept when it was refused, so the
    /// person can fix the form and save the same password.
    pub(crate) fn save_with_made<T>(
        &mut self,
        mut changes: Vec<FieldChange>,
        save: impl FnOnce(&mut Self, Vec<FieldChange>) -> AppResult<T>,
    ) -> AppResult<T> {
        self.session()?;
        let used = self.made.fill(&mut changes)?;
        let saved = save(self, changes)?;
        for made in used {
            self.made.drop_one(made);
        }
        Ok(saved)
    }
}

impl App {
    /// Makes a value from `recipe`, within the rules of the login's site
    /// when it has some (D236), and keeps it for the form that asked.
    /// `replaces` is the one the form had, wiped now.
    pub fn make_secret(
        &self,
        recipe: &Recipe,
        url: Option<&str>,
        rule: Option<&str>,
        replaces: Option<u64>,
    ) -> AppResult<Made> {
        let preview = self.generator_preview(recipe, url, rule)?;
        let value = match site_rule_of(rule, url) {
            Some((rule, _)) => recipe.generate_for(&rule),
            None => recipe.generate(),
        }
        .map_err(|e| AppError::refused(e.to_string()))?;
        self.call(move |core| {
            core.clock.touch(Instant::now());
            core.session()?;
            if let Some(old) = replaces {
                core.made.drop_one(old);
            }
            Ok(Made {
                made: core.made.keep(value),
                preview,
            })
        })
    }

    /// The bytes of a value made for an open form, to show or to copy.
    /// It is new and in no item yet, so no item's gate applies.
    pub fn made_secret(&self, made: u64) -> AppResult<Revealed> {
        self.call(move |core| {
            core.clock.touch(Instant::now());
            core.session()?;
            Ok(Revealed::from_text(core.made.get(made)?))
        })
    }

    /// Wipes a value its form no longer wants (closed, or typed instead).
    pub fn drop_made(&self, made: u64) -> AppResult<()> {
        self.call(move |core| {
            core.made.drop_one(made);
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ErrorCode, GateInput, LockPolicy, Paths};

    fn open() -> (tempfile::TempDir, App) {
        let dir = tempfile::tempdir().unwrap();
        let paths = Paths::resolve(Some(dir.path().join("snds/identity")), None).unwrap();
        let app = App::start(paths, None, LockPolicy::default());
        app.open_or_create_plain().unwrap();
        (dir, app)
    }

    fn text(r: &Revealed) -> String {
        String::from_utf8(r.expose().to_vec()).unwrap()
    }

    #[test]
    fn what_was_shown_is_what_is_saved() {
        let (_dir, app) = open();
        let made = app
            .make_secret(&Recipe::words(5), None, None, None)
            .unwrap();
        let shown = text(&app.made_secret(made.made).unwrap());
        // What goes to the shell with the number says nothing of the value.
        assert!(!serde_json::to_string(&made).unwrap().contains(&shown));

        let changes = || {
            vec![
                FieldChange::text("user", "me"),
                FieldChange::new("pw", Change::Made(made.made)),
            ]
        };
        // A refused save keeps it, for the next try.
        assert!(app.add_item("nonsense", None, false, changes()).is_err());
        assert_eq!(text(&app.made_secret(made.made).unwrap()), shown);

        let id = app
            .add_item("login", Some("Site"), false, changes())
            .unwrap();
        let saved = app.reveal(&id, "pw", GateInput::default()).unwrap();
        assert_eq!(text(&saved), shown);
        // Saved, so no longer kept.
        assert!(app.made_secret(made.made).is_err());

        // An edit takes one too.
        let next = app
            .make_secret(&Recipe::words(4), None, None, None)
            .unwrap();
        let shown = text(&app.made_secret(next.made).unwrap());
        let edit = vec![
            FieldChange::new("user", Change::Keep),
            FieldChange::new("pw", Change::Made(next.made)),
        ];
        app.edit_item(&id, None, edit, GateInput::default())
            .unwrap();
        let saved = app.reveal(&id, "pw", GateInput::default()).unwrap();
        assert_eq!(text(&saved), shown);
    }

    #[test]
    fn a_new_one_replaces_the_old_and_follows_the_sites_rules() {
        let (_dir, app) = open();
        let strong = Recipe::from(lockdown_crypto::generator::PasswordRule::STRONG);
        let first = app.make_secret(&strong, None, None, None).unwrap();
        let second = app
            .make_secret(
                &strong,
                None,
                Some("minlength: 6; maxlength: 6; allowed: digit;"),
                Some(first.made),
            )
            .unwrap();
        assert!(app.made_secret(first.made).is_err());
        let value = text(&app.made_secret(second.made).unwrap());
        assert_eq!(value.len(), 6);
        assert!(value.chars().all(|c| c.is_ascii_digit()));
        assert!(second.preview.site.is_some());
        app.drop_made(second.made).unwrap();
        assert!(app.made_secret(second.made).is_err());
    }

    #[test]
    fn a_lock_wipes_it_and_a_save_never_swaps_in_another() {
        let (_dir, app) = open();
        let made = app
            .make_secret(&Recipe::words(5), None, None, None)
            .unwrap();
        app.lock().unwrap();
        assert_eq!(
            app.made_secret(made.made).unwrap_err().code,
            ErrorCode::Locked
        );
        assert_eq!(
            app.make_secret(&Recipe::words(5), None, None, None)
                .unwrap_err()
                .code,
            ErrorCode::Locked
        );
        app.open_or_create_plain().unwrap();
        let other = app
            .make_secret(&Recipe::words(5), None, None, None)
            .unwrap();
        assert_ne!(other.made, made.made);
        let err = app
            .add_item(
                "login",
                Some("Site"),
                false,
                vec![FieldChange::new("pw", Change::Made(made.made))],
            )
            .unwrap_err();
        assert_eq!(err.message, GONE);
        assert!(app.list().unwrap().is_empty());
    }

    #[test]
    fn only_so_many_are_kept() {
        let (_dir, app) = open();
        let first = app
            .make_secret(&Recipe::words(3), None, None, None)
            .unwrap();
        for _ in 0..KEPT {
            app.make_secret(&Recipe::words(3), None, None, None)
                .unwrap();
        }
        assert!(app.made_secret(first.made).is_err());
    }
}

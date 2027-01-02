//! The recovery kit as a person types or scans it (D1071): the code on the
//! page that holds both lines, and a typing slip said so it can be found.

use ecosystem_identity::RecoveryKit;
use lockdown_vault::Id;
use zeroize::Zeroizing;

/// The prefix of the code printed on a recovery kit. What follows is the
/// Secret Key and the recovery code as printed, with a colon between.
pub const KIT_QR_PREFIX: &str = "lockdown:kit:v1:";

/// Characters in each line as typed, without the dashes.
const SECRET_KEY_CHARS: usize = 28;
const RECOVERY_CODE_CHARS: usize = 32;
/// The page prints both in groups of four.
const GROUP: usize = 4;

/// The two lines of a kit, read from its code. Wiped when it drops.
#[derive(Clone, serde::Serialize, zeroize::ZeroizeOnDrop)]
pub struct KitLines {
    pub secret_key: String,
    pub recovery_code: String,
}

/// The text of the code on a kit's page.
pub fn kit_code(secret_key: &str, recovery_code: &str) -> Zeroizing<String> {
    Zeroizing::new(format!("{KIT_QR_PREFIX}{secret_key}:{recovery_code}"))
}

/// Reads [`kit_code`]'s text; `None` for any other code.
pub fn read_kit_code(text: &str) -> Option<KitLines> {
    let (secret_key, recovery_code) = text.strip_prefix(KIT_QR_PREFIX)?.split_once(':')?;
    let line = |s: &str| {
        !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    };
    (line(secret_key) && line(recovery_code)).then(|| KitLines {
        secret_key: secret_key.into(),
        recovery_code: recovery_code.into(),
    })
}

/// A kit's code found in a camera frame (grey pixels, row by row).
pub fn kit_qr(width: u32, height: u32, luma: &[u8]) -> Option<KitLines> {
    let text = Zeroizing::new(crate::scan::decode_qr(width, height, luma)?);
    read_kit_code(&text)
}

/// The kit from its two typed lines. A slip names the line and the group it
/// is in, so the person looks there and not at every character.
pub fn read_kit(
    profile_id: Id,
    secret_key: &str,
    recovery_code: &str,
) -> Result<RecoveryKit, String> {
    RecoveryKit::from_text(profile_id, secret_key, recovery_code).map_err(|_| {
        slip("Secret Key", secret_key, SECRET_KEY_CHARS)
            .or_else(|| slip("recovery code", recovery_code, RECOVERY_CODE_CHARS))
            .unwrap_or_else(|| {
                "Check the last group of each line. One character isn't what the page has.".into()
            })
    })
}

/// What is wrong with one typed line, if its length or a character says.
/// O, I and L are read as 0 and 1, so U is the only letter a kit refuses.
fn slip(name: &str, typed: &str, want: usize) -> Option<String> {
    let typed = Zeroizing::new(
        typed
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .collect::<String>(),
    );
    if let Some(at) = typed.chars().position(|c| c.eq_ignore_ascii_case(&'u')) {
        return Some(format!(
            "Check the {} group of your {name}. Kits never use the letter U.",
            ordinal(at / GROUP)
        ));
    }
    let n = typed.len();
    (n != want)
        .then(|| format!("Your {name} has {want} characters, in groups of four. You typed {n}."))
}

fn ordinal(i: usize) -> &'static str {
    const WORDS: [&str; 8] = [
        "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth",
    ];
    WORDS.get(i).copied().unwrap_or("last")
}

#[cfg(test)]
mod tests {
    use super::*;

    const SK: &str = "A1-K7QF2-M9XWD-4RHT6-PLC8Z-B3NVQ5";
    const RC: &str = "RC4F-9K2M-XQ7H-TDPL-8B3Z-NW5V-6YEA-J2KD";

    #[test]
    fn the_code_on_the_page_reads_back_as_both_lines() {
        // The window draws the same text (`kitCode`, once-page.tsx).
        let text = kit_code(SK, RC);
        assert_eq!(
            text.as_str(),
            "lockdown:kit:v1:A1-K7QF2-M9XWD-4RHT6-PLC8Z-B3NVQ5:RC4F-9K2M-XQ7H-TDPL-8B3Z-NW5V-6YEA-J2KD"
        );
        let lines = read_kit_code(&text).unwrap();
        assert_eq!(lines.secret_key, SK);
        assert_eq!(lines.recovery_code, RC);
        for other in [
            "lockdown:contact:v1:abc",
            "lockdown:kit:v1:only-one",
            "lockdown:kit:v1:a b:c",
            "lockdown:kit:v1::",
        ] {
            assert!(read_kit_code(other).is_none(), "{other}");
        }
    }

    #[test]
    fn a_camera_frame_of_the_page_gives_both_lines() {
        let rows = crate::qr::rows(&kit_code(SK, RC)).0;
        let (px, quiet) = (5, 4);
        let side = (rows.len() + 2 * quiet) * px;
        let mut luma = vec![255u8; side * side];
        for (r, row) in rows.iter().enumerate() {
            for (c, m) in row.bytes().enumerate().filter(|(_, m)| *m == b'1') {
                debug_assert_eq!(m, b'1');
                for y in 0..px {
                    let at = ((r + quiet) * px + y) * side + (c + quiet) * px;
                    luma[at..at + px].fill(0);
                }
            }
        }
        let lines = kit_qr(side as u32, side as u32, &luma).expect("the code reads");
        assert_eq!(lines.secret_key, SK);
        assert_eq!(lines.recovery_code, RC);
        assert!(kit_qr(8, 8, &[255; 64]).is_none());
    }

    #[test]
    fn a_slip_names_the_line_and_the_group() {
        let id = Id::new();
        let say = |sk: &str, rc: &str| read_kit(id, sk, rc).unwrap_err();
        assert_eq!(
            say(SK, &RC.replace("TDPL", "TDPU")),
            "Check the fourth group of your recovery code. Kits never use the letter U."
        );
        assert_eq!(
            say(SK, &RC[..34]),
            "Your recovery code has 32 characters, in groups of four. You typed 28."
        );
        assert_eq!(
            say(&SK[..20], RC),
            "Your Secret Key has 28 characters, in groups of four. You typed 17."
        );
    }
}

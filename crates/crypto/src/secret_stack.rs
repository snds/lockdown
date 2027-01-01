//! The secret stack: a key's short-lived copies built on locked pages and
//! wiped before the call returns (docs/plan/58-stack-wipe.md; closes D606
//! and D617).
//!
//! It lives in the identity crate since D668 closed
//! (`ecosystem_identity::secret_stack`, its decision 0004), so that crate's
//! keys and Lockdown's run on one set of blocks, as they share one page
//! table. What stays here is the check that Lockdown's own calls (Ed25519,
//! ML-DSA-65, the OPAQUE server) fit their blocks.

pub use ecosystem_identity::secret_stack::*;

#[cfg(all(test, any(unix, windows)))]
mod tests {
    use std::hint::black_box;
    use std::time::Instant;

    use super::*;

    /// Each wrapped call in this crate, measured on its own: its tier and
    /// how deep it reached.
    fn depths() -> Vec<(&'static str, Tier, usize)> {
        use crate::auth::{LoginClient, OpaqueServer, RegistrationClient};
        use crate::pq_sign::PqSigningKey;
        let mut out = Vec::new();
        let mut note = |name, tier, f: &mut dyn FnMut()| {
            f();
            out.push((name, tier, testing::last_depth()));
        };
        let ed = crate::SigningKey::from_bytes([1; 32]);
        note("ed25519 from_bytes", Tier::Light, &mut || {
            black_box(crate::SigningKey::from_bytes([2; 32]));
        });
        note("ed25519 from (clone)", Tier::Light, &mut || {
            black_box(crate::SigningKey::from(ed.inner().clone()));
        });
        note("ed25519 sign", Tier::Light, &mut || {
            black_box(ed.sign(b"a vault head"));
        });
        let pq = PqSigningKey::from_seed([4; 32]);
        note("ml-dsa-65 from_seed", Tier::Deep, &mut || {
            black_box(PqSigningKey::from_seed([3; 32]));
        });
        note("ml-dsa-65 sign", Tier::Deep, &mut || {
            black_box(pq.sign(b"a vault head", b"lockdown/test/v1").unwrap());
        });
        let server = OpaqueServer::generate().unwrap();
        note("opaque setup new", Tier::Deep, &mut || {
            black_box(OpaqueServer::generate().unwrap());
        });
        let bytes = server.to_bytes();
        note("opaque setup deserialize", Tier::Deep, &mut || {
            black_box(OpaqueServer::from_bytes(bytes.expose()).unwrap());
        });
        let login = b"me@example.com";
        let (client, request) = RegistrationClient::start("a long password").unwrap();
        let mut response = Vec::new();
        note("opaque registration answer", Tier::Deep, &mut || {
            response = server.registration_response(login, &request).unwrap();
        });
        let (upload, _) = client.finish("a long password", &response).unwrap();
        let file = OpaqueServer::password_file(&upload).unwrap();
        let (client, request) = LoginClient::start("a long password").unwrap();
        let mut answer = None;
        note("opaque login answer", Tier::Deep, &mut || {
            answer = Some(server.login_response(login, Some(&file), &request).unwrap());
        });
        let (response, state) = answer.unwrap();
        let finished = client.finish("a long password", &response).unwrap();
        note("opaque login finish", Tier::Deep, &mut || {
            black_box(OpaqueServer::login_finish(&state, &finished.finalization).unwrap());
        });
        out
    }

    #[test]
    fn every_wrapped_call_stays_well_clear_of_the_guard() {
        testing::pinned(|| {
            let depths = depths();
            for (name, tier, depth) in &depths {
                let room = size(*tier);
                println!("secret stack: {name} ({tier:?}): {depth} bytes of {room}");
                assert!(*depth > 0, "{name} ran on a block");
                // A quarter of its block spare at least: a call that gets
                // close to the guard fails here first.
                assert!(
                    depth * 4 <= room * 3,
                    "{name} reached {depth} of {room} bytes: too close to the guard"
                );
            }
            assert!(deepest() >= depths.iter().map(|d| d.2).max().unwrap_or(0));
        });
    }

    #[test]
    fn signing_time_on_and_off_the_secret_stack() {
        let key = crate::SigningKey::from_bytes([9; 32]);
        let n = 200;
        let message = [7u8; 256];
        let time = |f: &dyn Fn() -> [u8; 64]| {
            let start = Instant::now();
            for _ in 0..n {
                black_box(f());
            }
            start.elapsed() / n
        };
        let off = || ed25519_dalek::Signer::sign(key.inner(), &message).to_bytes();
        let on = || key.sign(&message);
        // Warm both paths (a block is made on first use).
        assert_eq!(off(), on());
        let (off_t, on_t) = (time(&off), time(&on));
        println!("ed25519 sign: {off_t:?} on the thread's stack, {on_t:?} on the secret stack");
    }
}

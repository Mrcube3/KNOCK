extern crate std;

use super::*;
use soroban_sdk::testutils::storage::{Instance as _, Persistent as _};
use soroban_sdk::testutils::{Address as _, Ledger as _};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{vec, Env};

const T0: u64 = 1_000_000;
const HOUR: u64 = 3_600;

struct Setup {
    e: Env,
    list: Address,
    k1: Address,
    k2: Address,
    k3: Address,
    outsider: Address,
}

fn setup() -> Setup {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(T0);
    let k1 = Address::generate(&e);
    let k2 = Address::generate(&e);
    let k3 = Address::generate(&e);
    let outsider = Address::generate(&e);
    let list = e.register(KnockList, (k1.clone(), k2.clone(), k3.clone()));
    Setup {
        e,
        list,
        k1,
        k2,
        k3,
        outsider,
    }
}

impl Setup {
    fn c(&self) -> KnockListClient<'_> {
        KnockListClient::new(&self.e, &self.list)
    }
}

#[test]
fn starts_clean_and_fresh() {
    let s = setup();
    let l = s.c().look(&s.outsider);
    assert!(!l.flagged);
    assert_eq!(l.version, 1);
    assert_eq!(l.confirmed, T0);
    assert_eq!(l.reason, 0);
    assert_eq!(
        s.c().keepers(),
        vec![&s.e, s.k1.clone(), s.k2.clone(), s.k3.clone()]
    );
    assert!(s.c().is_keeper(&s.k1));
    assert!(!s.c().is_keeper(&s.outsider));
}

#[test]
fn two_of_three_keepers_flag_and_unflag() {
    let s = setup();
    let who = Address::generate(&s.e);

    // Any two of the three work: k1 + k3.
    s.c().flag(&s.k1, &s.k3, &who, &7, &(T0 + 24 * HOUR));
    let l = s.c().look(&who);
    assert!(l.flagged);
    assert_eq!(l.version, 2);
    assert_eq!(l.reason, 7);
    assert_eq!(l.since, T0);
    assert_eq!(l.ends, T0 + 24 * HOUR);
    assert_eq!(l.confirmed, T0);
    // Other addresses stay clean.
    assert!(!s.c().look(&s.outsider).flagged);

    // A different pair removes it: k2 + k3.
    s.c().unflag(&s.k2, &s.k3, &who);
    let l = s.c().look(&who);
    assert!(!l.flagged);
    assert_eq!(l.version, 3);
}

#[test]
fn one_keeper_alone_cannot_flag_or_unflag() {
    let s = setup();
    let who = Address::generate(&s.e);

    // Same keeper twice is not two keepers.
    assert_eq!(
        s.c().try_flag(&s.k1, &s.k1, &who, &1, &(T0 + HOUR)),
        Err(Ok(ListError::SameKeeper))
    );
    // One keeper + one stranger is not two keepers.
    assert_eq!(
        s.c().try_flag(&s.k1, &s.outsider, &who, &1, &(T0 + HOUR)),
        Err(Ok(ListError::NotKeeper))
    );
    // Stranger + stranger.
    assert_eq!(
        s.c().try_flag(
            &s.outsider,
            &Address::generate(&s.e),
            &who,
            &1,
            &(T0 + HOUR)
        ),
        Err(Ok(ListError::NotKeeper))
    );
    assert!(!s.c().look(&who).flagged);
    assert_eq!(s.c().version(), 1);

    // Add a real warning, then try to remove it with one keeper alone.
    s.c().flag(&s.k1, &s.k2, &who, &1, &(T0 + HOUR));
    assert_eq!(
        s.c().try_unflag(&s.k1, &s.k1, &who),
        Err(Ok(ListError::SameKeeper))
    );
    assert_eq!(
        s.c().try_unflag(&s.k2, &s.outsider, &who),
        Err(Ok(ListError::NotKeeper))
    );
    assert!(s.c().look(&who).flagged);
    assert_eq!(s.c().version(), 2);
}

#[test]
fn missing_authorization_is_refused() {
    let s = setup();
    let who = Address::generate(&s.e);

    s.e.mock_auths(&[]);
    assert!(s
        .c()
        .try_flag(&s.k1, &s.k2, &who, &1, &(T0 + HOUR))
        .is_err());
    s.e.mock_all_auths();
    assert!(!s.c().look(&who).flagged);

    s.e.mock_auths(&[]);
    assert!(s.c().try_confirm(&s.k1).is_err());
    s.e.mock_all_auths();

    s.c().flag(&s.k1, &s.k2, &who, &1, &(T0 + HOUR));
    s.e.mock_auths(&[]);
    assert!(s.c().try_unflag(&s.k1, &s.k2, &who).is_err());
    s.e.mock_all_auths();
    assert!(s.c().look(&who).flagged);
}

#[test]
fn bad_inputs_are_refused() {
    let s = setup();
    let who = Address::generate(&s.e);
    assert_eq!(
        s.c().try_flag(&s.k1, &s.k2, &who, &0, &(T0 + HOUR)),
        Err(Ok(ListError::ReasonRequired))
    );
    assert_eq!(
        s.c().try_flag(&s.k1, &s.k2, &who, &1, &T0),
        Err(Ok(ListError::EndNotInFuture))
    );
    assert_eq!(
        s.c().try_flag(&s.k1, &s.k2, &who, &1, &(T0 - 1)),
        Err(Ok(ListError::EndNotInFuture))
    );
    // Nothing was written.
    assert_eq!(s.c().version(), 1);
    assert!(!s.c().look(&who).flagged);
}

#[test]
fn warning_expires_by_itself_and_can_be_renewed() {
    let s = setup();
    let who = Address::generate(&s.e);
    s.c().flag(&s.k1, &s.k2, &who, &3, &(T0 + HOUR));
    assert!(s.c().look(&who).flagged);

    // One second after the end date it is no longer a warning.
    s.e.ledger().with_mut(|l| l.timestamp = T0 + HOUR + 1);
    let l = s.c().look(&who);
    assert!(!l.flagged);
    assert_eq!(l.reason, 3); // details still visible for the record
    assert_eq!(l.ends, T0 + HOUR);
    // Removing an expired warning is not allowed and not needed.
    assert_eq!(
        s.c().try_unflag(&s.k1, &s.k2, &who),
        Err(Ok(ListError::NoActiveWarning))
    );
    assert_eq!(s.c().version(), 2);

    // Renewal needs two keepers and starts a fresh period.
    let now = T0 + 10 * HOUR;
    s.e.ledger().with_mut(|l| l.timestamp = now);
    s.c().flag(&s.k2, &s.k3, &who, &3, &(now + 48 * HOUR));
    let l = s.c().look(&who);
    assert!(l.flagged);
    assert_eq!(l.since, now);
    assert_eq!(l.ends, now + 48 * HOUR);
    assert_eq!(l.version, 3);

    // Still flagged one second before the end.
    s.e.ledger().with_mut(|l| l.timestamp = now + 48 * HOUR);
    assert!(s.c().look(&who).flagged);
    s.e.ledger().with_mut(|l| l.timestamp = now + 48 * HOUR + 1);
    assert!(!s.c().look(&who).flagged);
}

#[test]
fn any_one_keeper_confirms_freshness_but_strangers_cannot() {
    let s = setup();
    s.e.ledger().with_mut(|l| l.timestamp = T0 + 2 * HOUR);
    // Nothing confirmed since T0.
    assert_eq!(s.c().confirmed_at(), T0);
    assert_eq!(s.c().look(&s.outsider).confirmed, T0);

    assert_eq!(
        s.c().try_confirm(&s.outsider),
        Err(Ok(ListError::NotKeeper))
    );

    s.c().confirm(&s.k2);
    assert_eq!(s.c().confirmed_at(), T0 + 2 * HOUR);
    assert_eq!(s.c().look(&s.outsider).confirmed, T0 + 2 * HOUR);
    assert_eq!(s.c().version(), 1); // confirming is not a list change

    // Flagging also refreshes the confirmed time.
    let who = Address::generate(&s.e);
    s.e.ledger().with_mut(|l| l.timestamp = T0 + 5 * HOUR);
    s.c().flag(&s.k1, &s.k3, &who, &9, &(T0 + 9 * HOUR));
    assert_eq!(s.c().confirmed_at(), T0 + 5 * HOUR);
}

#[test]
fn keepers_have_no_way_to_move_money() {
    let s = setup();
    // Put money in the list contract. No function of the list can move it:
    // the contract never calls a token.
    let admin = Address::generate(&s.e);
    let sac = s.e.register_stellar_asset_contract_v2(admin);
    let coin = sac.address();
    let token = TokenClient::new(&s.e, &coin);
    StellarAssetClient::new(&s.e, &coin).mint(&s.list, &1_000);

    let who = Address::generate(&s.e);
    s.c().flag(&s.k1, &s.k2, &who, &1, &(T0 + HOUR));
    s.c().unflag(&s.k2, &s.k3, &who);
    s.c().confirm(&s.k1);
    assert_eq!(token.balance(&s.list), 1_000);
}

#[test]
fn constructor_rejects_duplicate_keepers() {
    let e = Env::default();
    let a = Address::generate(&e);
    let b = Address::generate(&e);
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        e.register(KnockList, (a.clone(), a.clone(), b.clone()));
    }));
    assert!(r.is_err());
}

#[test]
fn storage_lifetime_is_extended() {
    let s = setup();
    let who = Address::generate(&s.e);
    s.c().flag(&s.k1, &s.k2, &who, &1, &(T0 + HOUR));
    // Instance TTL and the warning entry TTL were extended to about 90 days.
    let instance_ttl =
        s.e.as_contract(&s.list, || s.e.storage().instance().get_ttl());
    let warning_ttl = s.e.as_contract(&s.list, || {
        s.e.storage()
            .persistent()
            .get_ttl(&Key::Warning(who.clone()))
    });
    assert!(
        instance_ttl > TTL_EXTEND - 10,
        "instance ttl {instance_ttl}"
    );
    assert!(warning_ttl > TTL_EXTEND - 10, "warning ttl {warning_ttl}");
    assert!(instance_ttl <= TTL_EXTEND);
    assert!(warning_ttl <= TTL_EXTEND);
}

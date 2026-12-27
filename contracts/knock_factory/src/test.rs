extern crate std;

use super::*;
use knock_list::{KnockList, KnockListClient};
use knock_pocket::{MaybeNote, PocketError, Sender, State};
use soroban_sdk::testutils::{Address as _, IssuerFlags, Ledger as _, MockAuth, MockAuthInvoke};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{Env, IntoVal, Val, Vec};

/// The pocket contract built by scripts/build-contracts.sh. The factory can
/// only deploy real pocket code, so the tests deploy the real thing.
const POCKET_WASM: &[u8] = include_bytes!("../fixtures/knock_pocket.wasm");

const T0: u64 = 1_000_000;
const DAY: u64 = 86_400;
const PRICE: i128 = 500;

struct F {
    e: Env,
    coin: Address,
    list: Address,
    k2: Address,
    factory: Address,
    wasm_hash: BytesN<32>,
}

impl F {
    fn c(&self) -> KnockFactoryClient<'_> {
        KnockFactoryClient::new(&self.e, &self.factory)
    }
    fn l(&self) -> KnockListClient<'_> {
        KnockListClient::new(&self.e, &self.list)
    }
    fn bal(&self, a: &Address) -> i128 {
        TokenClient::new(&self.e, &self.coin).balance(a)
    }
    fn salt(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.e, &[n; 32])
    }
    fn deal(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.e, &[n.wrapping_add(100); 32])
    }
}

fn setup() -> F {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(T0);
    let issuer = Address::generate(&e);
    let sac = e.register_stellar_asset_contract_v2(issuer);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let coin = sac.address();
    let k1 = Address::generate(&e);
    let k2 = Address::generate(&e);
    let k3 = Address::generate(&e);
    let list = e.register(KnockList, (k1, k2.clone(), k3));
    let wasm_hash = e.deployer().upload_contract_wasm(POCKET_WASM);
    let factory = e.register(KnockFactory, (wasm_hash.clone(), list.clone()));
    F {
        e,
        coin,
        list,
        k2,
        factory,
        wasm_hash,
    }
}

fn with_auth<T>(
    f: &F,
    who: &Address,
    contract: &Address,
    fn_name: &str,
    args: Vec<Val>,
    call: impl FnOnce() -> T,
) -> T {
    let invoke = MockAuthInvoke {
        contract,
        fn_name,
        args,
        sub_invokes: &[],
    };
    f.e.mock_auths(&[MockAuth {
        address: who,
        invoke: &invoke,
    }]);
    let r = call();
    f.e.mock_all_auths();
    r
}

#[test]
fn create_deploys_a_real_pocket_at_a_known_address() {
    let f = setup();
    let owner = Address::generate(&f.e);
    let buyer = Address::generate(&f.e);
    let merchant = Address::generate(&f.e);
    let salt = f.salt(1);
    let deal = f.deal(1);
    let last_day = T0 + 7 * DAY;

    // The address is known before deployment.
    let predicted = f.c().address_for(&owner, &salt);
    assert_ne!(predicted, f.factory);
    assert_ne!(predicted, f.list);
    assert_eq!(f.c().pocket_count(&owner), 0);

    let addr = f
        .c()
        .create(&owner, &deal, &f.coin, &PRICE, &last_day, &salt);
    assert_eq!(addr, predicted);
    assert_eq!(f.c().pocket_count(&owner), 1);
    assert_eq!(f.c().address_for(&owner, &salt), addr);
    assert_eq!(f.c().wasm_hash(), f.wasm_hash);
    assert_eq!(f.c().list(), f.list);

    // The deployed contract is a real pocket with the fixed rules.
    let p = knock_pocket::KnockPocketClient::new(&f.e, &addr);
    let st = p.status();
    assert_eq!(st.owner, owner);
    assert_eq!(st.coin, f.coin);
    assert_eq!(st.price, PRICE);
    assert_eq!(st.deal, deal);
    assert_eq!(st.last_day, last_day);
    assert_eq!(st.list, f.list);
    assert_eq!(st.state, State::Empty);
    assert_eq!(st.note, MaybeNote::NoNote);

    // And it works end to end.
    StellarAssetClient::new(&f.e, &f.coin).mint(&buyer, &2_000);
    p.knock(&buyer);
    f.l().confirm(&f.k2);
    p.open(&deal, &false);
    p.pay(&merchant, &PRICE);
    assert_eq!(f.bal(&merchant), PRICE);
    let st = p.status();
    assert_eq!(st.state, State::Accepted);
    assert_eq!(st.left, 0);
    match st.note {
        MaybeNote::Note(n) => assert_eq!(n.from, Sender::Known(buyer)),
        MaybeNote::NoNote => panic!("no note"),
    }
}

#[test]
fn every_payment_gets_its_own_address() {
    let f = setup();
    let owner = Address::generate(&f.e);
    let other_owner = Address::generate(&f.e);
    let salt = f.salt(1);
    let deal = f.deal(1);
    let last_day = T0 + 7 * DAY;

    let a = f
        .c()
        .create(&owner, &deal, &f.coin, &PRICE, &last_day, &salt);
    // Same owner, different salt: a different address.
    let b = f
        .c()
        .create(&owner, &deal, &f.coin, &PRICE, &last_day, &f.salt(2));
    // Same salt, different owner: a different address.
    let c = f
        .c()
        .create(&other_owner, &deal, &f.coin, &PRICE, &last_day, &salt);
    assert_ne!(a, b);
    assert_ne!(a, c);
    assert_ne!(b, c);
    assert_eq!(f.c().pocket_count(&owner), 2);
    assert_eq!(f.c().pocket_count(&other_owner), 1);

    // A second pocket can take a payment independently of the first.
    let buyer = Address::generate(&f.e);
    StellarAssetClient::new(&f.e, &f.coin).mint(&buyer, &1_000);
    knock_pocket::KnockPocketClient::new(&f.e, &b).knock(&buyer);
    assert_eq!(f.bal(&b), PRICE);
    assert_eq!(f.bal(&a), 0);
    assert_eq!(f.bal(&c), 0);
}

#[test]
fn attack_factory_address_cannot_be_taken_first() {
    let f = setup();
    let victim = Address::generate(&f.e);
    let thief = Address::generate(&f.e);
    let salt = f.salt(9);
    let deal = f.deal(9);
    let last_day = T0 + DAY;
    let predicted = f.c().address_for(&victim, &salt);

    // The thief names the victim as owner and the victim's salt. Without the
    // victim's authorization the call is refused, even with the thief's own auth.
    let r = with_auth(
        &f,
        &thief,
        &f.factory,
        "create",
        (&victim, &deal, &f.coin, PRICE, last_day, &salt).into_val(&f.e),
        || {
            f.c()
                .try_create(&victim, &deal, &f.coin, &PRICE, &last_day, &salt)
        },
    );
    assert!(r.is_err());
    // And with no authorization at all.
    f.e.mock_auths(&[]);
    assert!(f
        .c()
        .try_create(&victim, &deal, &f.coin, &PRICE, &last_day, &salt)
        .is_err());
    f.e.mock_all_auths();

    // Nothing was deployed at the predicted address.
    let probe = f.e.try_invoke_contract::<Val, Val>(
        &predicted,
        &soroban_sdk::Symbol::new(&f.e, "status"),
        Vec::new(&f.e),
    );
    assert!(probe.is_err());

    // The thief can only create a pocket for themselves, and with the same
    // salt that lands at a different address, not at the victim's one.
    let thief_pocket = f
        .c()
        .create(&thief, &deal, &f.coin, &PRICE, &last_day, &salt);
    assert_ne!(thief_pocket, predicted);
    assert_eq!(f.c().address_for(&thief, &salt), thief_pocket);

    // The victim's address is still free and can be created later by the victim.
    let addr = f
        .c()
        .create(&victim, &deal, &f.coin, &PRICE, &last_day, &salt);
    assert_eq!(addr, predicted);
    assert_ne!(addr, thief_pocket);

    // Once taken, the same (owner, salt) can never be deployed again.
    assert_eq!(
        f.c()
            .try_create(&victim, &deal, &f.coin, &PRICE, &last_day, &salt),
        Err(Ok(FactoryError::AlreadyCreated))
    );
    // Even with different deal or price: the salt belongs to that one pocket.
    assert_eq!(
        f.c()
            .try_create(&victim, &f.deal(77), &f.coin, &999, &last_day, &salt),
        Err(Ok(FactoryError::AlreadyCreated))
    );
}

#[test]
fn owner_must_approve_creation() {
    let f = setup();
    let owner = Address::generate(&f.e);
    let salt = f.salt(3);
    let deal = f.deal(3);
    f.e.mock_auths(&[]);
    assert!(f
        .c()
        .try_create(&owner, &deal, &f.coin, &PRICE, &(T0 + DAY), &salt)
        .is_err());
    f.e.mock_all_auths();
    assert_eq!(f.c().pocket_count(&owner), 0);
    // With the owner's authorization it works.
    let addr = f
        .c()
        .create(&owner, &deal, &f.coin, &PRICE, &(T0 + DAY), &salt);
    assert_eq!(addr, f.c().address_for(&owner, &salt));
}

#[test]
fn bad_inputs_are_refused_and_deploy_nothing() {
    let f = setup();
    let owner = Address::generate(&f.e);
    let deal = f.deal(1);
    let salt = f.salt(1);
    let last = T0 + DAY;
    assert_eq!(
        f.c().try_create(&owner, &deal, &f.coin, &0, &last, &salt),
        Err(Ok(FactoryError::ZeroPrice))
    );
    assert_eq!(
        f.c().try_create(&owner, &deal, &f.coin, &-5, &last, &salt),
        Err(Ok(FactoryError::ZeroPrice))
    );
    assert_eq!(
        f.c().try_create(&owner, &deal, &f.coin, &PRICE, &T0, &salt),
        Err(Ok(FactoryError::LastDayPassed))
    );
    assert_eq!(
        f.c()
            .try_create(&owner, &deal, &f.coin, &PRICE, &(T0 - 1), &salt),
        Err(Ok(FactoryError::LastDayPassed))
    );
    assert_eq!(f.c().pocket_count(&owner), 0);
    // The salt was not burned by a failed call.
    let addr = f.c().create(&owner, &deal, &f.coin, &PRICE, &last, &salt);
    assert_eq!(addr, f.c().address_for(&owner, &salt));
}

#[test]
fn pockets_are_listed_with_pages() {
    let f = setup();
    let owner = Address::generate(&f.e);
    let other = Address::generate(&f.e);
    let last = T0 + 30 * DAY;
    let mut made = Vec::new(&f.e);
    for i in 1..=7u8 {
        let a = f.c().create(
            &owner,
            &f.deal(i),
            &f.coin,
            &(PRICE + i as i128),
            &last,
            &f.salt(i),
        );
        made.push_back(a);
    }
    assert_eq!(f.c().pocket_count(&owner), 7);
    assert_eq!(f.c().pocket_count(&other), 0);

    // Page 0 of size 3.
    let p0 = f.c().pockets(&owner, &0, &3);
    assert_eq!(p0.total, 7);
    assert_eq!(p0.page, 0);
    assert_eq!(p0.page_size, 3);
    assert_eq!(p0.items.len(), 3);
    for i in 0..3u32 {
        assert_eq!(p0.items.get(i).unwrap(), made.get(i).unwrap());
    }
    // Page 1.
    let p1 = f.c().pockets(&owner, &1, &3);
    assert_eq!(p1.items.len(), 3);
    for i in 0..3u32 {
        assert_eq!(p1.items.get(i).unwrap(), made.get(i + 3).unwrap());
    }
    // Page 2: the last one.
    let p2 = f.c().pockets(&owner, &2, &3);
    assert_eq!(p2.items.len(), 1);
    assert_eq!(p2.items.get(0).unwrap(), made.get(6).unwrap());
    // Page 3: past the end, still reports the total.
    let p3 = f.c().pockets(&owner, &3, &3);
    assert_eq!(p3.items.len(), 0);
    assert_eq!(p3.total, 7);
    // A huge page number does not overflow.
    let p_huge = f.c().pockets(&owner, &u32::MAX, &50);
    assert_eq!(p_huge.items.len(), 0);
    assert_eq!(p_huge.total, 7);

    // Size 0 means the default page size; a huge size is capped.
    let p_default = f.c().pockets(&owner, &0, &0);
    assert_eq!(p_default.page_size, DEFAULT_PAGE_SIZE);
    assert_eq!(p_default.items.len(), 7);
    let p_capped = f.c().pockets(&owner, &0, &10_000);
    assert_eq!(p_capped.page_size, MAX_PAGE_SIZE);
    assert_eq!(p_capped.items.len(), 7);

    // Another owner sees nothing; one pocket for another owner is listed only there.
    assert_eq!(f.c().pockets(&other, &0, &10).items.len(), 0);
    let o = f
        .c()
        .create(&other, &f.deal(50), &f.coin, &PRICE, &last, &f.salt(50));
    let po = f.c().pockets(&other, &0, &10);
    assert_eq!(po.total, 1);
    assert_eq!(po.items.get(0).unwrap(), o);
    assert_eq!(f.c().pockets(&owner, &0, &50).total, 7);
}

#[test]
fn factory_has_no_upgrade_function() {
    let f = setup();
    let probe = f.e.try_invoke_contract::<Val, Val>(
        &f.factory,
        &soroban_sdk::Symbol::new(&f.e, "upgrade"),
        Vec::new(&f.e),
    );
    assert!(probe.is_err());
}

#[test]
fn pocket_from_factory_refuses_second_payment_and_keeps_its_rules() {
    let f = setup();
    let owner = Address::generate(&f.e);
    let buyer = Address::generate(&f.e);
    let thief = Address::generate(&f.e);
    let deal = f.deal(5);
    let addr = f
        .c()
        .create(&owner, &deal, &f.coin, &PRICE, &(T0 + DAY), &f.salt(5));
    StellarAssetClient::new(&f.e, &f.coin).mint(&buyer, &1_000);
    StellarAssetClient::new(&f.e, &f.coin).mint(&thief, &1_000);
    let p = knock_pocket::KnockPocketClient::new(&f.e, &addr);
    p.knock(&buyer);
    assert_eq!(p.try_knock(&thief), Err(Ok(PocketError::WrongState)));
    assert_eq!(f.bal(&thief), 1_000);
    // Wrong deal fingerprint is refused.
    assert_eq!(
        p.try_open(&f.deal(6), &false),
        Err(Ok(PocketError::WrongDeal))
    );
    p.open(&deal, &false);
    assert_eq!(p.status().state, State::Accepted);
}

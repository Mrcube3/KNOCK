extern crate std;

use super::*;
use knock_list::{KnockList, KnockListClient};
use soroban_sdk::testutils::storage::{Instance as _, Persistent as _, Temporary as _};
use soroban_sdk::testutils::{Address as _, IssuerFlags, Ledger as _, MockAuth, MockAuthInvoke};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{Env, IntoVal, Val, Vec};

const T0: u64 = 1_000_000;
const HOUR: u64 = 3_600;
const DAY: u64 = 86_400;
const PRICE: i128 = 500;

// ------------------------------------------------------------------ test coins

/// A coin that keeps 1 unit of every transfer as a fee. Used to prove that
/// `knock` counts the amount that really arrived.
#[contract]
pub struct FeeToken;

#[contractimpl]
impl FeeToken {
    pub fn mint(e: Env, to: Address, amount: i128) {
        let b = Self::balance(e.clone(), to.clone());
        e.storage().persistent().set(&to, &(b + amount));
    }
    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&id).unwrap_or(0)
    }
    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let fb = Self::balance(e.clone(), from.clone());
        assert!(fb >= amount);
        e.storage().persistent().set(&from, &(fb - amount));
        let tb = Self::balance(e.clone(), to.clone());
        e.storage().persistent().set(&to, &(tb + amount - 1));
    }
}

/// A coin that calls back into the pocket during every transfer that touches
/// the pocket, trying to spend, accept or return money in the middle of the
/// transfer. Every such attempt must fail.
#[contract]
pub struct ReentrantToken;

#[contracttype]
enum ReentrantKey {
    Pocket,
    Attempts,
    Successes,
}

#[contractimpl]
impl ReentrantToken {
    pub fn set_pocket(e: Env, pocket: Address) {
        e.storage().instance().set(&ReentrantKey::Pocket, &pocket);
    }
    pub fn mint(e: Env, to: Address, amount: i128) {
        let b = Self::balance(e.clone(), to.clone());
        e.storage().persistent().set(&to, &(b + amount));
    }
    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&id).unwrap_or(0)
    }
    pub fn attempts(e: Env) -> u32 {
        e.storage()
            .instance()
            .get(&ReentrantKey::Attempts)
            .unwrap_or(0)
    }
    pub fn successes(e: Env) -> u32 {
        e.storage()
            .instance()
            .get(&ReentrantKey::Successes)
            .unwrap_or(0)
    }
    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let fb = Self::balance(e.clone(), from.clone());
        assert!(fb >= amount);
        e.storage().persistent().set(&from, &(fb - amount));
        let tb = Self::balance(e.clone(), to.clone());
        e.storage().persistent().set(&to, &(tb + amount));

        let pocket: Option<Address> = e.storage().instance().get(&ReentrantKey::Pocket);
        if let Some(p) = pocket {
            if from == p || to == p {
                let mut bad = 0u32;
                // 1. Try to spend far more than the pocket holds or records.
                let pay = e.try_invoke_contract::<Val, Val>(
                    &p,
                    &soroban_sdk::Symbol::new(&e, "pay"),
                    (&to, 1_000_000i128).into_val(&e),
                );
                if matches!(pay, Ok(Ok(_))) {
                    bad += 1;
                }
                // 2. Try to accept pushed money while the pocket is busy.
                let accept = e.try_invoke_contract::<Val, Val>(
                    &p,
                    &soroban_sdk::Symbol::new(&e, "accept_unknown"),
                    Vec::new(&e),
                );
                if matches!(accept, Ok(Ok(_))) {
                    bad += 1;
                }
                // 3. Try to pull the money back to an outsider.
                let back = e.try_invoke_contract::<Val, Val>(
                    &p,
                    &soroban_sdk::Symbol::new(&e, "back"),
                    (to.clone(),).into_val(&e),
                );
                if matches!(back, Ok(Ok(_))) {
                    bad += 1;
                }
                let a: u32 = e
                    .storage()
                    .instance()
                    .get(&ReentrantKey::Attempts)
                    .unwrap_or(0);
                e.storage()
                    .instance()
                    .set(&ReentrantKey::Attempts, &(a + 1));
                if bad > 0 {
                    let s: u32 = e
                        .storage()
                        .instance()
                        .get(&ReentrantKey::Successes)
                        .unwrap_or(0);
                    e.storage()
                        .instance()
                        .set(&ReentrantKey::Successes, &(s + bad));
                }
            }
        }
    }
}

/// A list that always fails.
#[contract]
pub struct BrokenList;

#[contractimpl]
impl BrokenList {
    pub fn look(_e: Env, _who: Address) -> ListLook {
        panic!("list is down")
    }
}

/// A list that answers with strange values.
#[contract]
pub struct StrangeList;

#[contractimpl]
impl StrangeList {
    pub fn set_mode(e: Env, mode: u32) {
        e.storage().instance().set(&0u32, &mode);
    }
    pub fn look(e: Env, _who: Address) -> ListLook {
        let mode: u32 = e.storage().instance().get(&0u32).unwrap_or(0);
        let now = e.ledger().timestamp();
        if mode == 0 {
            // No real version.
            ListLook {
                flagged: false,
                version: 0,
                confirmed: now,
                reason: 0,
                since: 0,
                ends: 0,
            }
        } else {
            // Confirmed in the future.
            ListLook {
                flagged: false,
                version: 9,
                confirmed: now + 10_000,
                reason: 0,
                since: 0,
                ends: 0,
            }
        }
    }
}

// ----------------------------------------------------------------- test world

struct World {
    e: Env,
    coin: Address,
    issuer: Address,
    list: Address,
    k1: Address,
    k2: Address,
    k3: Address,
    owner: Address,
    buyer: Address,
    thief: Address,
    other: Address,
    merchant: Address,
    outsider: Address,
    deal: BytesN<32>,
    pocket: Address,
}

fn deal_bytes(e: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(e, &[n; 32])
}

fn mint(e: &Env, coin: &Address, to: &Address, amount: i128) {
    StellarAssetClient::new(e, coin).mint(to, &amount);
}

impl World {
    fn c(&self) -> KnockPocketClient<'_> {
        KnockPocketClient::new(&self.e, &self.pocket)
    }
    fn note(&self) -> Option<Note> {
        match self.c().note() {
            MaybeNote::Note(n) => Some(n),
            MaybeNote::NoNote => None,
        }
    }
    fn l(&self) -> KnockListClient<'_> {
        KnockListClient::new(&self.e, &self.list)
    }
    fn token(&self) -> TokenClient<'_> {
        TokenClient::new(&self.e, &self.coin)
    }
    fn sac(&self) -> StellarAssetClient<'_> {
        StellarAssetClient::new(&self.e, &self.coin)
    }
    fn bal(&self, a: &Address) -> i128 {
        self.token().balance(a)
    }
    fn confirm(&self) {
        self.l().confirm(&self.k1);
    }
    fn flag(&self, who: &Address, ends: u64) {
        self.l().flag(&self.k1, &self.k2, who, &1, &ends);
    }
    fn open_pocket(
        &self,
        owner: &Address,
        coin: &Address,
        price: i128,
        deal: &BytesN<32>,
        last_day: u64,
        list: &Address,
    ) -> Address {
        self.e.register(
            KnockPocket,
            (
                owner.clone(),
                coin.clone(),
                price,
                deal.clone(),
                last_day,
                list.clone(),
            ),
        )
    }
    fn now(&self) -> u64 {
        self.e.ledger().timestamp()
    }
    fn advance(&self, secs: u64) {
        self.e.ledger().with_mut(|l| l.timestamp += secs);
    }
}

fn setup() -> World {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(T0);
    let issuer = Address::generate(&e);
    let sac = e.register_stellar_asset_contract_v2(issuer.clone());
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    sac.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
    let coin = sac.address();
    let k1 = Address::generate(&e);
    let k2 = Address::generate(&e);
    let k3 = Address::generate(&e);
    let list = e.register(KnockList, (k1.clone(), k2.clone(), k3.clone()));
    let owner = Address::generate(&e);
    let buyer = Address::generate(&e);
    let thief = Address::generate(&e);
    let other = Address::generate(&e);
    let merchant = Address::generate(&e);
    let outsider = Address::generate(&e);
    for a in [&buyer, &thief, &other, &outsider] {
        mint(&e, &coin, a, 10_000);
    }
    let deal = deal_bytes(&e, 7);
    let pocket = e.register(
        KnockPocket,
        (
            owner.clone(),
            coin.clone(),
            PRICE,
            deal.clone(),
            T0 + 7 * DAY,
            list.clone(),
        ),
    );
    World {
        e,
        coin,
        issuer,
        list,
        k1,
        k2,
        k3,
        owner,
        buyer,
        thief,
        other,
        merchant,
        outsider,
        deal,
        pocket,
    }
}

/// Run `f` with authorization from `who` only, for one call. Restores the
/// permissive mock afterwards.
fn with_auth<T>(
    w: &World,
    who: &Address,
    contract: &Address,
    fn_name: &str,
    args: Vec<Val>,
    f: impl FnOnce() -> T,
) -> T {
    let invoke = MockAuthInvoke {
        contract,
        fn_name,
        args,
        sub_invokes: &[],
    };
    w.e.mock_auths(&[MockAuth {
        address: who,
        invoke: &invoke,
    }]);
    let r = f();
    w.e.mock_all_auths();
    r
}

// --------------------------------------------------------------- attack tests

#[test]
fn attack_flagged_buyer_is_refused_unless_owner_accepts_anyway() {
    let w = setup();
    w.flag(&w.thief, w.now() + DAY);
    w.c().knock(&w.thief);
    assert_eq!(w.c().status().state, State::Waiting);

    // Plain accept is refused.
    assert_eq!(
        w.c().try_open(&w.deal, &false),
        Err(Ok(PocketError::Flagged))
    );
    assert_eq!(w.c().status().state, State::Waiting);
    assert!(w.note().is_none());

    // The owner can still accept, but the note records the warning forever.
    w.advance(10);
    w.c().open(&w.deal, &true);
    let n = w.note().unwrap();
    assert_eq!(n.from, Sender::Known(w.thief.clone()));
    assert!(n.warned);
    assert!(n.accepted_anyway);
    assert_eq!(n.accepted, T0 + 10);
    assert_eq!(n.knocked, T0);
    assert_eq!(n.list_version, w.l().version());
    assert_eq!(w.c().status().state, State::Accepted);
}

#[test]
fn attack_owner_cannot_spend_waiting_money() {
    let w = setup();
    w.c().knock(&w.buyer);
    assert_eq!(
        w.c().try_pay(&w.merchant, &1),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(
        w.c().try_return_to_sender(),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(
        w.c().try_pay(&w.merchant, &PRICE),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(w.bal(&w.merchant), 0);
    assert_eq!(w.bal(&w.pocket), PRICE);
}

#[test]
fn attack_strangers_cannot_open_pay_return_or_back() {
    let w = setup();

    // No money knocked yet: a stranger cannot open.
    let r = with_auth(
        &w,
        &w.outsider,
        &w.pocket,
        "open",
        (&w.deal, false).into_val(&w.e),
        || w.c().try_open(&w.deal, &false),
    );
    assert!(r.is_err());

    w.c().knock(&w.buyer);

    // Stranger with its own authorization cannot open.
    let r = with_auth(
        &w,
        &w.outsider,
        &w.pocket,
        "open",
        (&w.deal, false).into_val(&w.e),
        || w.c().try_open(&w.deal, &false),
    );
    assert!(r.is_err());
    // The buyer cannot open either.
    let r = with_auth(
        &w,
        &w.buyer,
        &w.pocket,
        "open",
        (&w.deal, false).into_val(&w.e),
        || w.c().try_open(&w.deal, &false),
    );
    assert!(r.is_err());
    assert_eq!(w.c().status().state, State::Waiting);

    // No authorization at all: nothing works.
    w.e.mock_auths(&[]);
    assert!(w.c().try_open(&w.deal, &false).is_err());
    assert!(w.c().try_back(&w.buyer).is_err());
    assert!(w.c().try_back(&w.owner).is_err());
    w.e.mock_all_auths();
    assert_eq!(w.c().status().state, State::Waiting);

    w.c().open(&w.deal, &false);

    // After acceptance: stranger or buyer cannot spend or return the money.
    let r = with_auth(
        &w,
        &w.outsider,
        &w.pocket,
        "pay",
        (&w.merchant, 10i128).into_val(&w.e),
        || w.c().try_pay(&w.merchant, &10),
    );
    assert!(r.is_err());
    let r = with_auth(
        &w,
        &w.buyer,
        &w.pocket,
        "pay",
        (&w.merchant, 10i128).into_val(&w.e),
        || w.c().try_pay(&w.merchant, &10),
    );
    assert!(r.is_err());
    let r = with_auth(
        &w,
        &w.buyer,
        &w.pocket,
        "return_to_sender",
        Vec::new(&w.e),
        || w.c().try_return_to_sender(),
    );
    assert!(r.is_err());
    w.e.mock_auths(&[]);
    assert!(w.c().try_pay(&w.merchant, &10).is_err());
    assert!(w.c().try_return_to_sender().is_err());
    w.e.mock_all_auths();
    assert_eq!(w.bal(&w.merchant), 0);
    assert_eq!(w.c().status().left, PRICE);

    // Before acceptance only the buyer or the owner can push the money back.
    let w2 = setup();
    w2.c().knock(&w2.buyer);
    assert_eq!(
        w2.c().try_back(&w2.thief),
        Err(Ok(PocketError::NotBuyerOrOwner))
    );
    assert_eq!(
        w2.c().try_back(&w2.other),
        Err(Ok(PocketError::NotBuyerOrOwner))
    );
    assert_eq!(w2.bal(&w2.thief), 10_000);
    assert_eq!(w2.c().status().state, State::Waiting);
}

#[test]
fn attack_sender_cannot_take_money_back_after_acceptance() {
    let w = setup();
    w.c().knock(&w.buyer);
    w.c().open(&w.deal, &false);
    assert_eq!(w.c().try_back(&w.buyer), Err(Ok(PocketError::WrongState)));
    assert_eq!(w.c().try_back(&w.owner), Err(Ok(PocketError::WrongState)));
    assert_eq!(w.bal(&w.buyer), 10_000 - PRICE);
    assert_eq!(w.bal(&w.pocket), PRICE);

    // Also after the owner returned it to the sender, the same pocket is closed.
    w.c().return_to_sender();
    assert_eq!(w.bal(&w.buyer), 10_000);
    assert_eq!(w.c().try_back(&w.buyer), Err(Ok(PocketError::WrongState)));
}

#[test]
fn attack_deal_changed_after_money_knocked() {
    let w = setup();
    w.c().knock(&w.buyer);
    let other_deal = deal_bytes(&w.e, 99);
    assert_eq!(
        w.c().try_open(&other_deal, &false),
        Err(Ok(PocketError::WrongDeal))
    );
    assert_eq!(
        w.c().try_open(&other_deal, &true),
        Err(Ok(PocketError::WrongDeal))
    );
    assert_eq!(w.c().status().state, State::Waiting);
    assert!(w.note().is_none());
    // The right fingerprint still works.
    w.c().open(&w.deal, &false);
    assert_eq!(w.note().unwrap().deal, w.deal);
}

#[test]
fn attack_wrong_price_and_wrong_coin() {
    let w = setup();

    // A buyer who has less than the price cannot knock.
    let poor = Address::generate(&w.e);
    mint(&w.e, &w.coin, &poor, PRICE - 1);
    assert!(w.c().try_knock(&poor).is_err());
    assert_eq!(w.c().status().state, State::Empty);
    assert_eq!(w.bal(&poor), PRICE - 1);
    assert_eq!(w.bal(&w.pocket), 0);

    // A coin that keeps a fee: less than the price arrives, so it is refused.
    let fee_coin = w.e.register(FeeToken, ());
    FeeTokenClient::new(&w.e, &fee_coin).mint(&w.buyer, &1_000);
    let fee_pocket = w.open_pocket(&w.owner, &fee_coin, 500, &w.deal, T0 + DAY, &w.list);
    let fc = KnockPocketClient::new(&w.e, &fee_pocket);
    assert_eq!(fc.try_knock(&w.buyer), Err(Ok(PocketError::NotExactPrice)));
    assert_eq!(fc.status().state, State::Empty);
    assert_eq!(FeeTokenClient::new(&w.e, &fee_coin).balance(&fee_pocket), 0);
    assert_eq!(
        FeeTokenClient::new(&w.e, &fee_coin).balance(&w.buyer),
        1_000
    );

    // A different coin pushed into the pocket is not the deal's coin: it is
    // not counted as the buyer's payment and does not show up as unknown.
    let other_issuer = Address::generate(&w.e);
    let other_coin =
        w.e.register_stellar_asset_contract_v2(other_issuer)
            .address();
    mint(&w.e, &other_coin, &w.thief, 1_000);
    TokenClient::new(&w.e, &other_coin).transfer(&w.thief, &w.pocket, &50);
    let st = w.c().status();
    assert_eq!(st.real, 0);
    assert_eq!(st.unknown, 0);
    assert_eq!(st.state, State::Empty);
    // A real payment in the right coin still works and is counted exactly.
    w.c().knock(&w.buyer);
    let st = w.c().status();
    assert_eq!(st.real, PRICE);
    assert_eq!(st.left, PRICE);
    assert_eq!(st.unknown, 0);
    w.c().open(&w.deal, &false);
    assert_eq!(w.note().unwrap().amount, PRICE);
    assert_eq!(w.note().unwrap().coin, w.coin);
}

#[test]
fn attack_second_buyer_and_second_payment_are_refused() {
    let w = setup();
    w.c().knock(&w.buyer);
    assert_eq!(w.c().try_knock(&w.thief), Err(Ok(PocketError::WrongState)));
    w.c().open(&w.deal, &false);
    assert_eq!(w.c().try_knock(&w.thief), Err(Ok(PocketError::WrongState)));
    assert_eq!(w.bal(&w.thief), 10_000);

    // A pocket that was used once stays closed even after a refund.
    let w2 = setup();
    w2.c().knock(&w2.buyer);
    w2.c().back(&w2.buyer);
    assert_eq!(w2.c().status().state, State::Returned);
    assert_eq!(
        w2.c().try_knock(&w2.thief),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(w2.bal(&w2.thief), 10_000);
}

#[test]
fn attack_acceptance_repeated_for_a_newer_date_is_refused() {
    let w = setup();
    w.c().knock(&w.buyer);
    w.c().open(&w.deal, &false);
    let note = w.note().unwrap();
    let st = w.c().status();

    w.advance(10 * HOUR);
    w.confirm();
    assert_eq!(
        w.c().try_open(&w.deal, &false),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(
        w.c().try_open(&w.deal, &true),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(w.note().unwrap(), note);
    assert_eq!(w.note().unwrap().accepted, T0);
    assert_eq!(w.c().status().accepted_at, st.accepted_at);

    // Even after spending everything the note cannot be written again.
    w.c().pay(&w.merchant, &PRICE);
    assert_eq!(
        w.c().try_open(&w.deal, &false),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(w.note().unwrap(), note);
}

#[test]
fn attack_old_list_is_refused_even_when_accepting_anyway() {
    let w = setup();
    w.c().knock(&w.buyer);
    w.advance(2 * HOUR);
    assert_eq!(
        w.c().try_open(&w.deal, &false),
        Err(Ok(PocketError::OldList))
    );
    assert_eq!(
        w.c().try_open(&w.deal, &true),
        Err(Ok(PocketError::OldList))
    );
    assert_eq!(w.c().status().state, State::Waiting);

    // One keeper confirms the list is fresh again: now it works.
    w.confirm();
    w.c().open(&w.deal, &false);
    // Confirming freshness does not change the list version: it is still 1.
    assert_eq!(w.note().unwrap().list_version, 1);

    // Spending also refuses an old list: never treat an old list as green.
    w.advance(HOUR + 1);
    assert_eq!(
        w.c().try_pay(&w.merchant, &10),
        Err(Ok(PocketError::OldList))
    );
    assert_eq!(w.c().status().left, PRICE);
    w.confirm();
    w.c().pay(&w.merchant, &10);
    assert_eq!(w.c().status().left, PRICE - 10);
}

#[test]
fn attack_broken_or_strange_list_is_refused() {
    // A list that fails.
    let w = setup();
    let broken = w.e.register(BrokenList, ());
    let pocket = w.open_pocket(&w.owner, &w.coin, PRICE, &w.deal, T0 + DAY, &broken);
    let c = KnockPocketClient::new(&w.e, &pocket);
    c.knock(&w.buyer);
    assert!(c.try_open(&w.deal, &false).is_err());
    assert!(c.try_open(&w.deal, &true).is_err());
    assert_eq!(c.status().state, State::Waiting);
    assert_eq!(c.note(), MaybeNote::NoNote);

    // A list that answers with a bogus version.
    let strange = w.e.register(StrangeList, ());
    let pocket2 = w.open_pocket(&w.owner, &w.coin, PRICE, &w.deal, T0 + DAY, &strange);
    let c2 = KnockPocketClient::new(&w.e, &pocket2);
    c2.knock(&w.buyer);
    StrangeListClient::new(&w.e, &strange).set_mode(&0);
    assert_eq!(c2.try_open(&w.deal, &false), Err(Ok(PocketError::BadList)));
    // A list that says it was confirmed in the future.
    StrangeListClient::new(&w.e, &strange).set_mode(&1);
    assert_eq!(c2.try_open(&w.deal, &false), Err(Ok(PocketError::BadList)));
    assert_eq!(c2.status().state, State::Waiting);
}

#[test]
fn attack_one_keeper_alone_cannot_change_the_list() {
    let w = setup();
    w.c().knock(&w.thief);
    // One keeper twice, or one keeper plus a stranger: refused by the list.
    assert!(w
        .l()
        .try_flag(&w.k1, &w.k1, &w.thief, &1, &(w.now() + DAY))
        .is_err());
    assert!(w
        .l()
        .try_flag(&w.k1, &w.outsider, &w.thief, &1, &(w.now() + DAY))
        .is_err());
    w.confirm();
    // The buyer was never flagged, so acceptance works and writes warned=false.
    w.c().open(&w.deal, &false);
    let n = w.note().unwrap();
    assert!(!n.warned);
    assert!(!n.accepted_anyway);
}

#[test]
fn attack_warning_expires_by_itself() {
    let w = setup();
    w.flag(&w.buyer, T0 + 100);
    w.c().knock(&w.buyer);
    assert_eq!(
        w.c().try_open(&w.deal, &false),
        Err(Ok(PocketError::Flagged))
    );
    // Time passes the warning's end date: nobody had to remove it.
    w.advance(101);
    w.confirm();
    w.c().open(&w.deal, &false);
    let n = w.note().unwrap();
    assert!(!n.warned);
    assert!(!n.accepted_anyway);
}

#[test]
fn attack_keepers_cannot_move_money_open_or_change_notes() {
    let w = setup();
    w.c().knock(&w.buyer);
    w.c().open(&w.deal, &false);
    let note = w.note().unwrap();

    for keeper in [&w.k1, &w.k2, &w.k3] {
        let r = with_auth(
            &w,
            keeper,
            &w.pocket,
            "pay",
            (&w.merchant, 10i128).into_val(&w.e),
            || w.c().try_pay(&w.merchant, &10),
        );
        assert!(r.is_err());
        let r = with_auth(
            &w,
            keeper,
            &w.pocket,
            "return_to_sender",
            Vec::new(&w.e),
            || w.c().try_return_to_sender(),
        );
        assert!(r.is_err());
        let r = with_auth(
            &w,
            keeper,
            &w.pocket,
            "accept_unknown",
            Vec::new(&w.e),
            || w.c().try_accept_unknown(),
        );
        assert!(r.is_err());
        let r = with_auth(
            &w,
            keeper,
            &w.pocket,
            "open",
            (&w.deal, true).into_val(&w.e),
            || w.c().try_open(&w.deal, &true),
        );
        assert!(r.is_err());
    }
    assert_eq!(w.bal(&w.merchant), 0);
    assert_eq!(w.bal(&w.pocket), PRICE);
    assert_eq!(w.c().status().left, PRICE);
    assert_eq!(w.note().unwrap(), note);
}

#[test]
fn attack_buyer_flagged_later_stops_only_that_pocket() {
    let w = setup();
    // Pocket 1: buyer. Pocket 2: other person, same owner, same coin.
    let deal2 = deal_bytes(&w.e, 8);
    let pocket2 = w.open_pocket(&w.owner, &w.coin, PRICE, &deal2, T0 + DAY, &w.list);
    let c2 = KnockPocketClient::new(&w.e, &pocket2);

    w.c().knock(&w.buyer);
    w.c().open(&w.deal, &false);
    c2.knock(&w.other);
    c2.open(&deal2, &false);
    let note1 = w.note().unwrap();

    // A day later the buyer is flagged by two keepers.
    w.advance(DAY / 2);
    w.flag(&w.buyer, w.now() + DAY);
    w.confirm();

    // Pocket 1 stops, its note is unchanged.
    assert_eq!(
        w.c().try_pay(&w.merchant, &10),
        Err(Ok(PocketError::Flagged))
    );
    assert_eq!(
        w.c().try_pay(&w.merchant, &PRICE),
        Err(Ok(PocketError::Flagged))
    );
    assert_eq!(w.note().unwrap(), note1);
    assert_eq!(w.c().status().left, PRICE);

    // Pocket 2 still pays in full.
    c2.pay(&w.merchant, &PRICE);
    assert_eq!(w.bal(&w.merchant), PRICE);
    assert_eq!(c2.status().left, 0);

    // Pocket 1 can still return what is left to its buyer, even while flagged
    // and even when the list goes old afterwards.
    w.advance(3 * HOUR);
    w.c().return_to_sender();
    assert_eq!(w.c().status().state, State::Returned);
    assert_eq!(w.bal(&w.buyer), 10_000);
    assert_eq!(w.note().unwrap(), note1);
}

#[test]
fn attack_money_pushed_around_the_door_is_never_the_buyers_payment() {
    let w = setup();
    // Thief pushes 77 straight to the pocket address, no call to the pocket.
    w.token().transfer(&w.thief, &w.pocket, &77);
    let st = w.c().status();
    assert_eq!(st.state, State::Empty);
    assert_eq!(st.real, 77);
    assert_eq!(st.left, 0);
    assert_eq!(st.unknown, 77);
    assert_eq!(st.taken_back, 0);

    // It cannot be spent, opened, returned or accepted by anyone but the owner.
    assert_eq!(
        w.c().try_pay(&w.merchant, &1),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(
        w.c().try_open(&w.deal, &false),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(w.c().try_back(&w.thief), Err(Ok(PocketError::WrongState)));
    let r = with_auth(
        &w,
        &w.thief,
        &w.pocket,
        "accept_unknown",
        Vec::new(&w.e),
        || w.c().try_accept_unknown(),
    );
    assert!(r.is_err());
    assert_eq!(w.bal(&w.merchant), 0);

    // The owner may accept it. The note says "sender unknown" forever.
    w.advance(5);
    w.c().accept_unknown();
    let n = w.note().unwrap();
    assert_eq!(n.from, Sender::Unknown);
    assert_eq!(n.amount, 77);
    assert_eq!(n.coin, w.coin);
    assert_eq!(n.deal, BytesN::from_array(&w.e, &[0u8; 32]));
    assert_eq!(n.knocked, 0);
    assert_eq!(n.accepted, T0 + 5);
    assert_eq!(n.list_version, 0);
    assert!(!n.warned);
    assert!(!n.accepted_anyway);
    let st = w.c().status();
    assert_eq!(st.state, State::Accepted);
    assert_eq!(st.left, 77);
    assert_eq!(st.buyer, None);

    // It can now be spent (no buyer address, so no list check), never returned
    // to a "sender", and the note never changes.
    w.advance(5 * HOUR);
    w.c().pay(&w.merchant, &50);
    assert_eq!(w.note().unwrap(), n);
    assert_eq!(
        w.c().try_return_to_sender(),
        Err(Ok(PocketError::UnknownSender))
    );
    assert_eq!(
        w.c().try_pay(&w.merchant, &28),
        Err(Ok(PocketError::NotEnough))
    );
    w.c().pay(&w.merchant, &27);
    assert_eq!(w.note().unwrap(), n);
    assert_eq!(w.bal(&w.merchant), 77);
}

#[test]
fn attack_extra_money_added_is_shown_unknown_and_never_spent() {
    let w = setup();
    // Extra money arrives before the buyer knocks.
    w.token().transfer(&w.thief, &w.pocket, &77);
    w.c().knock(&w.buyer);
    let st = w.c().status();
    assert_eq!(st.state, State::Waiting);
    assert_eq!(st.left, PRICE);
    assert_eq!(st.real, PRICE + 77);
    assert_eq!(st.unknown, 77);

    // While waiting, the owner cannot accept the extra: the buyer's payment
    // comes first.
    assert_eq!(w.c().try_accept_unknown(), Err(Ok(PocketError::WrongState)));

    w.c().open(&w.deal, &false);
    let n = w.note().unwrap();
    assert_eq!(n.amount, PRICE); // only the price is counted as the buyer's payment
    assert_eq!(n.from, Sender::Known(w.buyer.clone()));

    // More extra arrives after acceptance.
    w.token().transfer(&w.thief, &w.pocket, &20);
    let st = w.c().status();
    assert_eq!(st.left, PRICE);
    assert_eq!(st.real, PRICE + 97);
    assert_eq!(st.unknown, 97);

    // The owner can spend the accepted price, not one unit more.
    assert_eq!(
        w.c().try_pay(&w.merchant, &(PRICE + 1)),
        Err(Ok(PocketError::NotEnough))
    );
    w.c().pay(&w.merchant, &PRICE);
    assert_eq!(w.bal(&w.merchant), PRICE);
    let st = w.c().status();
    assert_eq!(st.left, 0);
    assert_eq!(st.real, 97);
    assert_eq!(st.unknown, 97);
    // The accepted note cannot be rewritten to include the extra.
    assert_eq!(w.note().unwrap(), n);
    assert_eq!(w.c().try_accept_unknown(), Err(Ok(PocketError::WrongState)));
    assert_eq!(
        w.c().try_pay(&w.merchant, &1),
        Err(Ok(PocketError::NotEnough))
    );
    assert_eq!(
        w.c().try_return_to_sender(),
        Err(Ok(PocketError::NothingToReturn))
    );
    assert_eq!(w.note().unwrap(), n);
}

#[test]
fn attack_unknown_money_cannot_be_accepted_while_waiting_or_after_acceptance() {
    // While the buyer's payment waits, the extra 50 cannot be accepted first.
    let w = setup();
    w.c().knock(&w.buyer);
    w.token().transfer(&w.thief, &w.pocket, &50);
    assert_eq!(w.c().try_accept_unknown(), Err(Ok(PocketError::WrongState)));
    w.c().open(&w.deal, &false);
    // After acceptance the note exists and cannot be rewritten either.
    assert_eq!(w.c().try_accept_unknown(), Err(Ok(PocketError::WrongState)));

    // If the owner refuses the buyer's payment, the buyer gets the price back.
    // The extra 50 stays unknown, and no note exists for a refused payment.
    let w2 = setup();
    w2.c().knock(&w2.buyer);
    w2.token().transfer(&w2.thief, &w2.pocket, &50);
    w2.c().back(&w2.buyer);
    let st = w2.c().status();
    assert_eq!(st.state, State::Returned);
    assert_eq!(w2.bal(&w2.buyer), 10_000);
    assert_eq!(st.unknown, 50);
    assert!(w2.note().is_none());
    // The pushed 50 can be accepted only with the "sender unknown" label.
    w2.c().accept_unknown();
    assert_eq!(w2.note().unwrap().from, Sender::Unknown);
    assert_eq!(w2.note().unwrap().amount, 50);
}

#[test]
fn attack_call_back_in_during_transfer_fails() {
    let w = setup();
    let token = w.e.register(ReentrantToken, ());
    let tc = ReentrantTokenClient::new(&w.e, &token);
    let pocket = w.open_pocket(&w.owner, &token, PRICE, &w.deal, T0 + 10 * DAY, &w.list);
    tc.set_pocket(&pocket);
    tc.mint(&w.buyer, &5_000);
    tc.mint(&w.thief, &5_000);
    let c = KnockPocketClient::new(&w.e, &pocket);

    // 1. Callback during the buyer's knock transfer.
    c.knock(&w.buyer);
    assert_eq!(tc.attempts(), 1);
    assert_eq!(c.status().state, State::Waiting);
    c.open(&w.deal, &false);

    // 2. Callback during a pay-out.
    c.pay(&w.merchant, &200);
    assert_eq!(tc.attempts(), 2);
    let st = c.status();
    assert_eq!(st.left, 300);
    assert_eq!(tc.balance(&w.merchant), 200);

    // 3. Callback during return_to_sender.
    let w2 = setup();
    let token2 = w2.e.register(ReentrantToken, ());
    let tc2 = ReentrantTokenClient::new(&w2.e, &token2);
    let pocket2 = w2.open_pocket(&w2.owner, &token2, PRICE, &w2.deal, T0 + 10 * DAY, &w2.list);
    tc2.set_pocket(&pocket2);
    tc2.mint(&w2.buyer, &5_000);
    let c2 = KnockPocketClient::new(&w2.e, &pocket2);
    c2.knock(&w2.buyer);
    c2.open(&w2.deal, &false);
    c2.return_to_sender();
    assert_eq!(tc2.attempts(), 2);
    assert_eq!(tc2.balance(&w2.buyer), 5_000);
    assert_eq!(c2.status().state, State::Returned);

    // 4. Callback during back (refund before acceptance).
    let w3 = setup();
    let token3 = w3.e.register(ReentrantToken, ());
    let tc3 = ReentrantTokenClient::new(&w3.e, &token3);
    let pocket3 = w3.open_pocket(&w3.owner, &token3, PRICE, &w3.deal, T0 + 10 * DAY, &w3.list);
    tc3.set_pocket(&pocket3);
    tc3.mint(&w3.buyer, &5_000);
    let c3 = KnockPocketClient::new(&w3.e, &pocket3);
    c3.knock(&w3.buyer);
    c3.back(&w3.buyer);
    assert_eq!(tc3.attempts(), 2);
    assert_eq!(tc3.balance(&w3.buyer), 5_000);
    assert_eq!(c3.status().state, State::Returned);

    // No re-entrant call ever succeeded.
    assert_eq!(tc.successes(), 0);
    assert_eq!(tc2.successes(), 0);
    assert_eq!(tc3.successes(), 0);
}

#[test]
fn attack_one_pocket_frozen_by_the_coin_issuer_another_still_pays() {
    let w = setup();
    let deal2 = deal_bytes(&w.e, 8);
    let pocket2 = w.open_pocket(&w.owner, &w.coin, PRICE, &deal2, T0 + DAY, &w.list);
    let c2 = KnockPocketClient::new(&w.e, &pocket2);
    w.c().knock(&w.buyer);
    w.c().open(&w.deal, &false);
    c2.knock(&w.other);
    c2.open(&deal2, &false);

    // The issuer freezes pocket 1's address only.
    w.sac().set_authorized(&w.pocket, &false);

    // Spending from the frozen pocket fails cleanly: nothing moves, nothing is recorded.
    assert!(w.c().try_pay(&w.merchant, &100).is_err());
    let st = w.c().status();
    assert_eq!(st.state, State::Accepted);
    assert_eq!(st.left, PRICE);
    assert_eq!(st.spent, 0);
    assert_eq!(w.bal(&w.merchant), 0);
    assert_eq!(w.note().unwrap().amount, PRICE);
    // The issuer's freeze also blocks returning it to the buyer.
    assert!(w.c().try_return_to_sender().is_err());

    // Pocket 2 (a different address, not frozen) still pays in full.
    c2.pay(&w.merchant, &PRICE);
    assert_eq!(w.bal(&w.merchant), PRICE);
    assert_eq!(c2.status().left, 0);

    // Unfreezing lets pocket 1 work again.
    w.sac().set_authorized(&w.pocket, &true);
    w.c().pay(&w.merchant, &100);
    assert_eq!(w.c().status().left, PRICE - 100);
}

#[test]
fn attack_coin_issuer_takes_back_from_a_waiting_pocket() {
    // Case A: taken back while waiting, then the owner refuses the payment.
    let w = setup();
    w.c().knock(&w.buyer);
    w.sac().clawback(&w.pocket, &200);
    let st = w.c().status();
    assert_eq!(st.state, State::Waiting);
    assert_eq!(st.real, 300);
    assert_eq!(st.left, PRICE);
    assert_eq!(st.taken_back, 200);
    assert_eq!(st.unknown, 0);
    // Only what is really there goes back to the buyer.
    w.c().back(&w.owner);
    assert_eq!(w.bal(&w.buyer), 10_000 - 200);
    assert_eq!(w.c().status().state, State::Returned);
    assert_eq!(w.c().status().real, 0);

    // Case B: taken back while waiting, then the owner accepts anyway.
    let w = setup();
    w.c().knock(&w.buyer);
    w.sac().clawback(&w.pocket, &200);
    w.c().open(&w.deal, &false);
    let note = w.note().unwrap();
    assert_eq!(note.amount, PRICE); // the note is never rewritten
    let st = w.c().status();
    assert_eq!(st.left, PRICE);
    assert_eq!(st.real, 300);
    assert_eq!(st.taken_back, 200);
    // `pay` uses the real balance: 301 is refused, 300 works.
    assert_eq!(
        w.c().try_pay(&w.merchant, &301),
        Err(Ok(PocketError::NotEnough))
    );
    w.c().pay(&w.merchant, &300);
    assert_eq!(w.bal(&w.merchant), 300);
    assert_eq!(w.note().unwrap(), note);
    let st = w.c().status();
    assert_eq!(st.left, 200); // record still says 200 is left ...
    assert_eq!(st.real, 0);
    assert_eq!(st.taken_back, 200); // ... but the issuer took it
    assert_eq!(
        w.c().try_pay(&w.merchant, &1),
        Err(Ok(PocketError::NotEnough))
    );
    assert_eq!(
        w.c().try_return_to_sender(),
        Err(Ok(PocketError::NothingToReturn))
    );
}

#[test]
fn attack_coin_issuer_takes_back_from_an_accepted_pocket() {
    let w = setup();
    w.c().knock(&w.buyer);
    w.c().open(&w.deal, &false);
    let note = w.note().unwrap();

    w.sac().clawback(&w.pocket, &200);
    let st = w.c().status();
    assert_eq!(st.note, MaybeNote::Note(note.clone())); // note unchanged
    assert_eq!(st.left, PRICE);
    assert_eq!(st.real, 300);
    assert_eq!(st.taken_back, 200);

    w.c().pay(&w.merchant, &100);
    let st = w.c().status();
    assert_eq!(st.left, 400);
    assert_eq!(st.real, 200);
    assert_eq!(st.taken_back, 200);
    assert_eq!(
        w.c().try_pay(&w.merchant, &201),
        Err(Ok(PocketError::NotEnough))
    );

    // The owner can return what is really left to the buyer.
    w.c().return_to_sender();
    assert_eq!(w.bal(&w.buyer), 10_000 - PRICE + 200);
    let st = w.c().status();
    assert_eq!(st.state, State::Returned);
    assert_eq!(st.left, 0);
    assert_eq!(st.real, 0);
    assert_eq!(st.note, MaybeNote::Note(note.clone())); // still unchanged
}

// --------------------------------------------------------------- honest flows

#[test]
fn honest_pay_accept_spend_part_spend_rest() {
    let w = setup();
    // Buyer pays.
    w.c().knock(&w.buyer);
    assert_eq!(w.bal(&w.buyer), 10_000 - PRICE);
    assert_eq!(w.bal(&w.pocket), PRICE);
    let st = w.c().status();
    assert_eq!(st.state, State::Waiting);
    assert_eq!(st.buyer, Some(w.buyer.clone()));
    assert_eq!(st.knocked_at, T0);
    assert_eq!(st.note, MaybeNote::NoNote);

    // Owner accepts ten minutes later.
    w.advance(600);
    w.confirm();
    w.c().open(&w.deal, &false);
    let n = w.note().unwrap();
    assert_eq!(n.from, Sender::Known(w.buyer.clone()));
    assert_eq!(n.coin, w.coin);
    assert_eq!(n.amount, PRICE);
    assert_eq!(n.deal, w.deal);
    assert_eq!(n.knocked, T0);
    assert_eq!(n.accepted, T0 + 600);
    assert_eq!(n.list_version, 1);
    assert!(!n.warned);
    assert!(!n.accepted_anyway);

    // Spend part.
    w.c().pay(&w.merchant, &200);
    let st = w.c().status();
    assert_eq!(st.state, State::Accepted);
    assert_eq!(st.left, 300);
    assert_eq!(st.spent, 200);
    assert_eq!(w.bal(&w.merchant), 200);

    // Spend the rest.
    w.c().pay(&w.merchant, &300);
    let st = w.c().status();
    assert_eq!(st.left, 0);
    assert_eq!(st.real, 0);
    assert_eq!(st.spent, 500);
    assert_eq!(w.bal(&w.merchant), 500);
    assert_eq!(w.note().unwrap(), n); // note never changes
    assert!(w.total_supply_check());
}

impl World {
    /// Owner + merchant + buyer + pocket + thief + other + outsider always add
    /// up to what was minted.
    fn total_supply_check(&self) -> bool {
        let total = self.bal(&self.owner)
            + self.bal(&self.merchant)
            + self.bal(&self.buyer)
            + self.bal(&self.pocket)
            + self.bal(&self.thief)
            + self.bal(&self.other)
            + self.bal(&self.outsider);
        total == 40_000
    }
}

#[test]
fn honest_pay_then_refuse_returns_money_only_to_buyer() {
    let w = setup();
    w.c().knock(&w.buyer);
    w.advance(120);
    w.c().back(&w.owner);
    assert_eq!(w.bal(&w.buyer), 10_000);
    assert_eq!(w.bal(&w.pocket), 0);
    let st = w.c().status();
    assert_eq!(st.state, State::Returned);
    assert_eq!(st.left, 0);
    assert_eq!(st.note, MaybeNote::NoNote);
    assert_eq!(st.returned, PRICE);
    // Nothing can happen to this pocket any more.
    assert_eq!(
        w.c().try_open(&w.deal, &false),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(w.c().try_back(&w.buyer), Err(Ok(PocketError::WrongState)));
    assert_eq!(
        w.c().try_pay(&w.merchant, &1),
        Err(Ok(PocketError::WrongState))
    );
    assert_eq!(w.c().try_accept_unknown(), Err(Ok(PocketError::NoPayment)));
}

#[test]
fn honest_buyer_changes_mind_before_acceptance() {
    let w = setup();
    w.c().knock(&w.buyer);
    w.advance(30);
    w.c().back(&w.buyer);
    assert_eq!(w.bal(&w.buyer), 10_000);
    assert_eq!(w.c().status().state, State::Returned);
    assert!(w.note().is_none());
}

#[test]
fn honest_deal_expires_after_last_day() {
    let w = setup();
    // Knocking on the last day still works.
    let last = T0 + 7 * DAY;
    w.e.ledger().with_mut(|l| l.timestamp = last);
    w.c().knock(&w.buyer);
    // One second later the owner can no longer accept.
    w.advance(1);
    w.confirm();
    assert_eq!(
        w.c().try_open(&w.deal, &false),
        Err(Ok(PocketError::Expired))
    );
    assert!(w.c().status().expired);
    // Waiting money can always be taken back by the buyer.
    w.c().back(&w.buyer);
    assert_eq!(w.bal(&w.buyer), 10_000);
    assert_eq!(w.c().status().state, State::Returned);

    // A fresh pocket cannot be knocked after the last day.
    let w2 = setup();
    w2.e.ledger().with_mut(|l| l.timestamp = T0 + 7 * DAY + 1);
    assert_eq!(w2.c().try_knock(&w2.buyer), Err(Ok(PocketError::Expired)));
    assert_eq!(w2.c().status().state, State::Empty);
}

#[test]
fn amount_edges_are_refused() {
    let w = setup();
    w.c().knock(&w.buyer);
    w.c().open(&w.deal, &false);
    assert_eq!(
        w.c().try_pay(&w.merchant, &0),
        Err(Ok(PocketError::ZeroAmount))
    );
    assert_eq!(
        w.c().try_pay(&w.merchant, &-5),
        Err(Ok(PocketError::ZeroAmount))
    );
    assert_eq!(
        w.c().try_pay(&w.merchant, &(PRICE + 1)),
        Err(Ok(PocketError::NotEnough))
    );
    w.c().pay(&w.merchant, &PRICE);
    assert_eq!(
        w.c().try_pay(&w.merchant, &1),
        Err(Ok(PocketError::NotEnough))
    );
    assert_eq!(
        w.c().try_return_to_sender(),
        Err(Ok(PocketError::NothingToReturn))
    );
}

#[test]
fn constructor_refuses_zero_price() {
    let e = Env::default();
    let owner = Address::generate(&e);
    let coin = Address::generate(&e);
    let list = Address::generate(&e);
    let deal = deal_bytes(&e, 1);
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        e.register(
            KnockPocket,
            (
                owner.clone(),
                coin.clone(),
                0i128,
                deal.clone(),
                T0,
                list.clone(),
            ),
        );
    }));
    assert!(r.is_err());
}

#[test]
fn storage_lifetime_is_extended_and_persistent() {
    let w = setup();
    w.c().knock(&w.buyer);
    w.c().open(&w.deal, &false);
    w.c().pay(&w.merchant, &10);
    let data_ttl =
        w.e.as_contract(&w.pocket, || w.e.storage().persistent().get_ttl(&Key::Data));
    let inst_ttl =
        w.e.as_contract(&w.pocket, || w.e.storage().instance().get_ttl());
    assert!(data_ttl > TTL_EXTEND - 10, "data ttl {data_ttl}");
    assert!(data_ttl <= TTL_EXTEND);
    assert!(inst_ttl > TTL_EXTEND - 10, "instance ttl {inst_ttl}");
    assert!(inst_ttl <= TTL_EXTEND);
    // The record lives in persistent storage, never temporary.
    assert_eq!(
        w.e.as_contract(&w.pocket, || w.e.storage().temporary().all().len()),
        0
    );
}

#[test]
fn no_upgrade_or_admin_function_exists() {
    // The contract exposes no upgrade entry point: the only functions are the
    // documented ones. A caller trying "upgrade" is calling nothing.
    let w = setup();
    let probe = w.e.as_contract(&w.pocket, || {
        let key = soroban_sdk::Symbol::new(&w.e, "upgrade");
        w.e.try_invoke_contract::<Val, Val>(&w.pocket, &key, Vec::new(&w.e))
    });
    assert!(probe.is_err());
}

// ----------------------------------------------------------------- random test

struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed | 1)
    }
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        &items[self.below(items.len() as u64) as usize]
    }
}

struct Tracked {
    items: std::vec::Vec<(Address, i128)>,
}

impl Tracked {
    fn add(&mut self, a: &Address, delta: i128) {
        for (addr, v) in self.items.iter_mut() {
            if addr == a {
                *v += delta;
                return;
            }
        }
        self.items.push((a.clone(), delta));
    }
    fn verify(&self, w: &World) {
        for (a, v) in &self.items {
            assert_eq!(w.bal(a), *v, "unexpected balance change");
        }
    }
    fn verify_active(&self, w: &World, active: &[&Address]) {
        for a in active {
            let expected = self
                .items
                .iter()
                .find(|(addr, _)| addr == *a)
                .map(|(_, v)| *v)
                .unwrap_or(0);
            assert_eq!(w.bal(a), expected, "unexpected balance change");
        }
    }
    fn sum(&self) -> i128 {
        self.items.iter().map(|(_, v)| *v).sum()
    }
}

/// Thousands of random actions by the owner, buyers, a thief and the keepers.
/// After every single action:
/// - the pocket's real balance equals tracked money in minus money out,
/// - real == recorded + unknown - taken back,
/// - nobody holds money they should not,
/// - no accepted note ever changes, and only allowed state changes happen.
#[test]
fn random_actions_keep_the_books_balanced() {
    let w = setup();
    // Make the round actors rich so random pushes rarely run out of funds.
    for a in [&w.buyer, &w.thief, &w.other] {
        mint(&w.e, &w.coin, a, 1_000_000);
    }
    let mut rng = Rng::new(0x9E37_79B9_7F4A_7C15);
    let mut tracked = Tracked {
        items: std::vec::Vec::new(),
    };
    for a in [
        &w.owner,
        &w.buyer,
        &w.thief,
        &w.other,
        &w.merchant,
        &w.outsider,
        &w.issuer,
        &w.list,
    ] {
        tracked.add(a, w.bal(a));
    }
    let total_minted = tracked.sum();
    let mut burned: i128 = 0;
    let actors = [w.buyer.clone(), w.thief.clone(), w.other.clone()];
    let keepers = [w.k1.clone(), w.k2.clone(), w.k3.clone()];
    let mut total_actions: u32 = 0;
    let mut ok_actions: u32 = 0;
    let mut notes_written: u32 = 0;
    let mut pays: u32 = 0;
    let mut refunds: u32 = 0;
    let mut flags: u32 = 0;
    let mut clawbacks: u32 = 0;

    const ROUNDS: u32 = 60;
    const STEPS: u32 = 60;
    for _round in 0..ROUNDS {
        let price: i128 = *rng.pick(&[100i128, 250, 500, 777]);
        let now = w.now();
        let last_day = now + (1 + rng.below(3)) * (DAY / 2) + rng.below(HOUR);
        let mut dbytes = [0u8; 32];
        for i in 0..4 {
            let r = rng.next().to_le_bytes();
            dbytes[i * 8..(i + 1) * 8].copy_from_slice(&r);
        }
        let deal = BytesN::from_array(&w.e, &dbytes);
        let pocket = w.open_pocket(&w.owner, &w.coin, price, &deal, last_day, &w.list);
        let c = KnockPocketClient::new(&w.e, &pocket);
        tracked.add(&pocket, 0);

        let mut prev_state = State::Empty;

        for _step in 0..STEPS {
            total_actions += 1;
            let now = w.now();
            let before = c.status();
            let before_note = before.note.clone();
            let before_real = before.real;
            let before_left = before.left;
            let before_state = before.state;
            let did_ok: bool;

            let op = rng.below(100);
            if op < 13 {
                // Someone knocks.
                let from = rng.pick(&actors).clone();
                let r = c.try_knock(&from);
                let can = before_state == State::Empty && now <= last_day;
                if can {
                    assert_eq!(r, Ok(Ok(())));
                    tracked.add(&from, -price);
                    tracked.add(&pocket, price);
                    did_ok = true;
                } else {
                    assert!(r.is_err());
                    if now > last_day && before_state == State::Empty {
                        assert_eq!(r, Err(Ok(PocketError::Expired)));
                    } else {
                        assert_eq!(r, Err(Ok(PocketError::WrongState)));
                    }
                    did_ok = false;
                }
            } else if op < 27 {
                // Owner opens, sometimes with the wrong deal or "accept anyway".
                let wrong = rng.below(10) == 0;
                let even = rng.below(2) == 0;
                let d_arg = if wrong {
                    deal_bytes(&w.e, 123)
                } else {
                    deal.clone()
                };
                let r = c.try_open(&d_arg, &even);
                if before_state == State::Waiting {
                    let buyer = before.buyer.clone().unwrap();
                    let look = w.l().look(&buyer);
                    let fresh = look.version != 0
                        && look.confirmed <= now
                        && now - look.confirmed <= MAX_LIST_AGE;
                    if wrong {
                        assert_eq!(r, Err(Ok(PocketError::WrongDeal)));
                        did_ok = false;
                    } else if now > last_day {
                        assert_eq!(r, Err(Ok(PocketError::Expired)));
                        did_ok = false;
                    } else if look.version == 0 || look.confirmed > now {
                        assert_eq!(r, Err(Ok(PocketError::BadList)));
                        did_ok = false;
                    } else if !fresh {
                        assert_eq!(r, Err(Ok(PocketError::OldList)));
                        did_ok = false;
                    } else if look.flagged && !even {
                        assert_eq!(r, Err(Ok(PocketError::Flagged)));
                        did_ok = false;
                    } else {
                        assert_eq!(r, Ok(Ok(())));
                        let st = c.status();
                        let expected = Note {
                            from: Sender::Known(buyer),
                            coin: w.coin.clone(),
                            amount: price,
                            deal: deal.clone(),
                            knocked: before.knocked_at,
                            accepted: now,
                            list_version: look.version,
                            warned: look.flagged,
                            accepted_anyway: look.flagged && even,
                        };
                        assert_eq!(st.note, MaybeNote::Note(expected));
                        assert_eq!(st.state, State::Accepted);
                        assert_eq!(st.left, price);
                        assert_eq!(st.accepted_at, now);
                        did_ok = true;
                    }
                } else {
                    assert_eq!(r, Err(Ok(PocketError::WrongState)));
                    did_ok = false;
                }
            } else if op < 36 {
                // Buyer or owner pushes waiting money back; thief tries too.
                let by = rng
                    .pick(&[
                        w.buyer.clone(),
                        w.owner.clone(),
                        w.thief.clone(),
                        w.other.clone(),
                    ])
                    .clone();
                let r = c.try_back(&by);
                let buyer = before.buyer.clone();
                let allowed = before_state == State::Waiting
                    && buyer
                        .as_ref()
                        .map(|b| by == *b || by == w.owner)
                        .unwrap_or(false);
                if allowed {
                    assert_eq!(r, Ok(Ok(())));
                    let amt = before_left.min(before_real);
                    tracked.add(&pocket, -amt);
                    tracked.add(&buyer.unwrap(), amt);
                    refunds += 1;
                    did_ok = true;
                } else if before_state == State::Waiting {
                    assert_eq!(r, Err(Ok(PocketError::NotBuyerOrOwner)));
                    did_ok = false;
                } else {
                    assert_eq!(r, Err(Ok(PocketError::WrongState)));
                    did_ok = false;
                }
            } else if op < 52 {
                // Owner pays the merchant a random amount.
                let choices = [
                    0i128,
                    -1,
                    1,
                    50,
                    100,
                    price,
                    price + 1,
                    before_left,
                    before_left + 1,
                    before_left / 2,
                    before_real,
                ];
                let amount = *rng.pick(&choices);
                let r = c.try_pay(&w.merchant, &amount);
                let known_buyer = match &before_note {
                    MaybeNote::Note(n) => match &n.from {
                        Sender::Known(b) => Some(b.clone()),
                        Sender::Unknown => None,
                    },
                    MaybeNote::NoNote => None,
                };
                if before_state == State::Accepted {
                    if amount <= 0 {
                        assert_eq!(r, Err(Ok(PocketError::ZeroAmount)));
                        did_ok = false;
                    } else if let Some(b) = &known_buyer {
                        let look = w.l().look(b);
                        let avail = before_left.min(before_real);
                        if look.version == 0 || look.confirmed > now {
                            assert_eq!(r, Err(Ok(PocketError::BadList)));
                            did_ok = false;
                        } else if now - look.confirmed > MAX_LIST_AGE {
                            assert_eq!(r, Err(Ok(PocketError::OldList)));
                            did_ok = false;
                        } else if look.flagged {
                            assert_eq!(r, Err(Ok(PocketError::Flagged)));
                            did_ok = false;
                        } else if amount > avail {
                            assert_eq!(r, Err(Ok(PocketError::NotEnough)));
                            did_ok = false;
                        } else {
                            assert_eq!(r, Ok(Ok(())));
                            tracked.add(&pocket, -amount);
                            tracked.add(&w.merchant, amount);
                            pays += 1;
                            did_ok = true;
                        }
                    } else {
                        let avail = before_left.min(before_real);
                        if amount > avail {
                            assert_eq!(r, Err(Ok(PocketError::NotEnough)));
                            did_ok = false;
                        } else {
                            assert_eq!(r, Ok(Ok(())));
                            tracked.add(&pocket, -amount);
                            tracked.add(&w.merchant, amount);
                            pays += 1;
                            did_ok = true;
                        }
                    }
                } else {
                    assert_eq!(r, Err(Ok(PocketError::WrongState)));
                    did_ok = false;
                }
            } else if op < 59 {
                // Owner returns accepted money to the buyer.
                let r = c.try_return_to_sender();
                let known_buyer = match &before_note {
                    MaybeNote::Note(n) => match &n.from {
                        Sender::Known(b) => Some(b.clone()),
                        Sender::Unknown => None,
                    },
                    MaybeNote::NoNote => None,
                };
                let avail = before_left.min(before_real);
                if before_state == State::Accepted {
                    if let Some(b) = known_buyer {
                        if avail > 0 {
                            assert_eq!(r, Ok(Ok(())));
                            tracked.add(&pocket, -avail);
                            tracked.add(&b, avail);
                            refunds += 1;
                            did_ok = true;
                        } else {
                            assert_eq!(r, Err(Ok(PocketError::NothingToReturn)));
                            did_ok = false;
                        }
                    } else {
                        assert_eq!(r, Err(Ok(PocketError::UnknownSender)));
                        did_ok = false;
                    }
                } else {
                    assert_eq!(r, Err(Ok(PocketError::WrongState)));
                    did_ok = false;
                }
            } else if op < 64 {
                // Owner accepts money pushed straight in.
                let r = c.try_accept_unknown();
                let no_note = matches!(before_note, MaybeNote::NoNote);
                let open_state =
                    before_state == State::Empty || (before_state == State::Returned && no_note);
                if open_state && before_real > 0 {
                    assert_eq!(r, Ok(Ok(())));
                    let expected = Note {
                        from: Sender::Unknown,
                        coin: w.coin.clone(),
                        amount: before_real,
                        deal: BytesN::from_array(&w.e, &[0u8; 32]),
                        knocked: 0,
                        accepted: now,
                        list_version: 0,
                        warned: false,
                        accepted_anyway: false,
                    };
                    let st = c.status();
                    assert_eq!(st.note, MaybeNote::Note(expected));
                    assert_eq!(st.state, State::Accepted);
                    assert_eq!(st.left, before_real);
                    did_ok = true;
                } else if open_state {
                    assert_eq!(r, Err(Ok(PocketError::NoPayment)));
                    did_ok = false;
                } else {
                    assert_eq!(r, Err(Ok(PocketError::WrongState)));
                    did_ok = false;
                }
            } else if op < 72 {
                // A thief pushes money straight to the pocket, around the door.
                let amt = 1 + rng.below(250) as i128;
                w.token().transfer(&w.thief, &pocket, &amt);
                tracked.add(&w.thief, -amt);
                tracked.add(&pocket, amt);
                did_ok = true;
            } else if op < 76 {
                // The coin's issuer takes money back from the pocket.
                if before_real > 0 {
                    let amt = (1 + rng.below(300) as i128).min(before_real);
                    w.sac().clawback(&pocket, &amt);
                    tracked.add(&pocket, -amt);
                    burned += amt;
                    clawbacks += 1;
                    did_ok = true;
                } else {
                    did_ok = false;
                }
            } else if op < 83 {
                // One keeper confirms the list is fresh.
                let k = rng.pick(&keepers).clone();
                w.l().confirm(&k);
                did_ok = true;
            } else if op < 91 {
                // Two random keepers flag a random actor.
                let i = rng.below(3) as usize;
                let j = ((i as u64 + 1 + rng.below(2)) % 3) as usize;
                let who = rng.pick(&actors).clone();
                let reason = 1 + rng.below(5) as u32;
                let ends = now + 1 + rng.below(4 * HOUR);
                w.l().flag(&keepers[i], &keepers[j], &who, &reason, &ends);
                flags += 1;
                did_ok = true;
            } else if op < 95 {
                // Two random keepers try to remove a warning.
                let i = rng.below(3) as usize;
                let j = ((i as u64 + 1 + rng.below(2)) % 3) as usize;
                let who = rng.pick(&actors).clone();
                let _ = w.l().try_unflag(&keepers[i], &keepers[j], &who);
                did_ok = false;
            } else {
                // Time passes: a little, or enough to make the list old / warning expire.
                let secs = if rng.below(4) == 0 {
                    600 + rng.below(3 * HOUR)
                } else {
                    5 + rng.below(600)
                };
                w.advance(secs);
                did_ok = false;
            }
            if did_ok {
                ok_actions += 1;
            }

            // ------------------------------------------------- post-action checks
            let st = c.status();
            let now2 = w.now();

            // Money held equals tracked money, and nothing appeared from nowhere.
            tracked.verify_active(
                &w,
                &[
                    &w.owner,
                    &w.buyer,
                    &w.thief,
                    &w.other,
                    &w.merchant,
                    &w.outsider,
                    &w.issuer,
                    &w.list,
                    &pocket,
                ],
            );
            assert_eq!(w.bal(&pocket), st.real);
            assert_eq!(tracked.sum() + burned, total_minted);

            // real == recorded + unknown - taken back.
            let recorded = match st.state {
                State::Waiting | State::Accepted => st.left,
                _ => 0,
            };
            assert_eq!(st.real, recorded + st.unknown - st.taken_back);
            assert!(st.left >= 0, "left negative");
            assert!(st.unknown >= 0, "unknown negative");
            assert!(st.taken_back >= 0, "taken back negative");
            assert!(st.unknown == 0 || st.taken_back == 0);

            // Shape of each state.
            match st.state {
                State::Empty => {
                    assert_eq!(st.left, 0);
                    assert_eq!(st.note, MaybeNote::NoNote);
                    assert_eq!(st.buyer, None);
                }
                State::Waiting => {
                    assert_eq!(st.left, price);
                    assert_eq!(st.note, MaybeNote::NoNote);
                    assert!(st.buyer.is_some());
                }
                State::Accepted => {
                    assert!(st.left >= 0);
                    match &st.note {
                        MaybeNote::Note(n) => {
                            assert_eq!(n.coin, w.coin);
                            assert!(st.left <= n.amount);
                            if let Sender::Known(_) = n.from {
                                assert!(n.amount == price);
                            }
                        }
                        MaybeNote::NoNote => panic!("accepted without a note"),
                    }
                }
                State::Returned => {
                    assert_eq!(st.left, 0);
                }
            }
            assert_eq!(st.expired, st.state == State::Waiting && now2 > last_day);

            // Only allowed state changes.
            let allowed_transition = match (before_state, st.state) {
                (State::Empty, State::Empty)
                | (State::Empty, State::Waiting)
                | (State::Empty, State::Accepted) => true,
                (State::Waiting, State::Waiting)
                | (State::Waiting, State::Accepted)
                | (State::Waiting, State::Returned) => true,
                (State::Accepted, State::Accepted) | (State::Accepted, State::Returned) => true,
                (State::Returned, State::Returned) => true,
                // Only a returned pocket that never had a note can be accepted as unknown.
                (State::Returned, State::Accepted) => matches!(before_note, MaybeNote::NoNote),
                _ => false,
            };
            assert!(
                allowed_transition,
                "forbidden change {:?} -> {:?}",
                before_state, st.state
            );

            // No accepted note ever changes; a new note is only written on acceptance.
            match &before_note {
                MaybeNote::Note(old) => assert_eq!(
                    st.note,
                    MaybeNote::Note(old.clone()),
                    "an accepted note changed"
                ),
                MaybeNote::NoNote => {
                    if let MaybeNote::Note(n) = &st.note {
                        assert_eq!(st.state, State::Accepted);
                        assert_eq!(n.accepted, now2);
                        notes_written += 1;
                    }
                }
            }
            // A note never disappears.
            if let MaybeNote::Note(_) = &st.note {
                assert!(st.state == State::Accepted || st.state == State::Returned);
            }

            prev_state = st.state;
        }
        // The round is over. State at the end is consistent (checked above).
        let _ = prev_state;
    }

    // Every pocket left behind by earlier rounds still holds exactly its
    // tracked balance: nobody touched it after its round ended.
    tracked.verify(&w);

    // The random run really exercised the pocket and the list.
    assert_eq!(total_actions, ROUNDS * STEPS);
    assert!(notes_written >= 20, "notes written {notes_written}");
    assert!(pays >= 50, "pays {pays}");
    assert!(refunds >= 20, "refunds {refunds}");
    assert!(flags >= 20, "flags {flags}");
    assert!(clawbacks >= 20, "clawbacks {clawbacks}");
    assert!(ok_actions >= 300, "ok actions {ok_actions}");
}

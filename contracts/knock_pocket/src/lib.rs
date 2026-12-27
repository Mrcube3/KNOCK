#![no_std]
//! KNOCK pocket: one contract per deal, with its own address.
//!
//! Money is not the owner's until the owner accepts it. Each accepted payment
//! lives alone at its own address, with a note dated by Stellar.
//!
//! States and every allowed change:
//!
//! | From      | To        | Call |
//! |-----------|-----------|------|
//! | Empty     | Waiting   | `knock` |
//! | Empty     | Accepted  | `accept_unknown` (only if money was pushed in) |
//! | Waiting   | Accepted  | `open` (not after `last_day`, needs a fresh list) |
//! | Waiting   | Returned  | `back` (buyer or owner; money goes only to the buyer) |
//! | Accepted  | Accepted  | `pay` (partial or full; refused while the buyer is flagged) |
//! | Accepted  | Returned  | `return_to_sender` (owner; only to the buyer; works even when flagged) |
//! | Returned  | Accepted  | `accept_unknown` (only when no note exists and money was pushed in) |
//!
//! Everything else is refused. An accepted note is never changed or written
//! again. There is no upgrade function: the code hash is fixed by the factory.
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, token::TokenClient,
    Address, BytesN, Env,
};

/// ~30 days at 5 seconds per ledger: extend when an entry has less than this.
pub const TTL_THRESHOLD: u32 = 518_400;
/// ~90 days at 5 seconds per ledger: the TTL new and touched entries get.
pub const TTL_EXTEND: u32 = 1_555_200;
/// How old the list's last confirmation may be before we refuse to use it.
pub const MAX_LIST_AGE: u64 = 3_600;

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum PocketError {
    NotBuyerOrOwner = 1,
    WrongState = 2,
    WrongDeal = 3,
    Flagged = 4,
    OldList = 5,
    BadList = 6,
    Expired = 7,
    NotExactPrice = 8,
    NothingToReturn = 9,
    NotEnough = 10,
    ZeroAmount = 11,
    UnknownSender = 12,
    NotAccepted = 13,
    TransferMismatch = 14,
    NoPayment = 15,
}

#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Empty,
    Waiting,
    Accepted,
    Returned,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Sender {
    Known(Address),
    /// Money pushed straight to this address. The sender is not known and the
    /// note must say "sender unknown" forever.
    Unknown,
}

/// The dated note. Written once, when the owner accepts. It can never change.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Note {
    pub from: Sender,
    pub coin: Address,
    pub amount: i128,
    pub deal: BytesN<32>,
    /// When the buyer knocked. 0 for `Sender::Unknown` (never observed).
    pub knocked: u64,
    pub accepted: u64,
    /// List version when accepted. 0 for `Sender::Unknown` (no list check).
    pub list_version: u32,
    /// True if the buyer was flagged when the owner accepted.
    pub warned: bool,
    /// True if the buyer was flagged and the owner accepted anyway.
    pub accepted_anyway: bool,
}

/// A note that may not have been written yet.
#[allow(clippy::large_enum_variant)]
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum MaybeNote {
    NoNote,
    Note(Note),
}

fn note_of(m: &MaybeNote) -> Option<&Note> {
    match m {
        MaybeNote::Note(n) => Some(n),
        MaybeNote::NoNote => None,
    }
}

/// Mirror of the list contract's `look` result.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ListLook {
    pub flagged: bool,
    pub version: u32,
    pub confirmed: u64,
    pub reason: u32,
    pub since: u64,
    pub ends: u64,
}

#[contractclient(name = "ListClient")]
pub trait ListView {
    fn look(e: Env, who: Address) -> ListLook;
}

/// Everything a page needs to show, in one read.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Status {
    pub owner: Address,
    pub coin: Address,
    pub price: i128,
    pub deal: BytesN<32>,
    pub last_day: u64,
    pub list: Address,
    pub state: State,
    pub buyer: Option<Address>,
    pub knocked_at: u64,
    pub accepted_at: u64,
    /// Recorded amount still claimable: the price while waiting, what is left
    /// of accepted money afterwards, 0 in empty or returned pockets.
    pub left: i128,
    /// Real coin balance held at this address right now.
    pub real: i128,
    /// Real balance above the recorded amount: money pushed around the door.
    pub unknown: i128,
    /// Recorded amount the coin's issuer took back (clawback).
    pub taken_back: i128,
    pub expired: bool,
    pub spent: i128,
    pub returned: i128,
    pub note: MaybeNote,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
struct Config {
    owner: Address,
    coin: Address,
    price: i128,
    deal: BytesN<32>,
    last_day: u64,
    list: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
struct Data {
    state: State,
    from: Option<Address>,
    knocked_at: u64,
    /// Recorded claim: the price while waiting, what is left while accepted.
    left: i128,
    spent: i128,
    returned: i128,
    note: MaybeNote,
}

#[contracttype]
enum Key {
    Config,
    Data,
}

#[contract]
pub struct KnockPocket;

#[contractimpl]
impl KnockPocket {
    /// Fixes the owner, coin, exact price, deal fingerprint, last day and list
    /// address. None of them can change later.
    pub fn __constructor(
        e: Env,
        owner: Address,
        coin: Address,
        price: i128,
        deal: BytesN<32>,
        last_day: u64,
        list: Address,
    ) {
        assert!(price > 0, "price must be positive");
        let cfg = Config {
            owner,
            coin,
            price,
            deal,
            last_day,
            list,
        };
        e.storage().instance().set(&Key::Config, &cfg);
        let d = Data {
            state: State::Empty,
            from: None,
            knocked_at: 0,
            left: 0,
            spent: 0,
            returned: 0,
            note: MaybeNote::NoNote,
        };
        e.storage().persistent().set(&Key::Data, &d);
        e.storage()
            .persistent()
            .extend_ttl(&Key::Data, TTL_THRESHOLD, TTL_EXTEND);
        e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }

    // ---------------------------------------------------------------- internals

    fn cfg(e: &Env) -> Config {
        e.storage().instance().get(&Key::Config).unwrap()
    }

    fn load(e: &Env) -> Data {
        e.storage().persistent().get(&Key::Data).unwrap()
    }

    /// Save before any money moves out (checks-effects-interactions), and
    /// extend storage lifetime so the record does not expire.
    fn save(e: &Env, d: &Data) {
        e.storage().persistent().set(&Key::Data, d);
        e.storage()
            .persistent()
            .extend_ttl(&Key::Data, TTL_THRESHOLD, TTL_EXTEND);
        e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }

    /// A list is usable only if it answered, has a real version, its last
    /// confirmation is not in the future and is not older than one hour.
    /// Anything strange is refused: never accept by default.
    fn check_fresh(look: &ListLook, now: u64) -> Result<(), PocketError> {
        if look.version == 0 || look.confirmed > now {
            return Err(PocketError::BadList);
        }
        if now - look.confirmed > MAX_LIST_AGE {
            return Err(PocketError::OldList);
        }
        Ok(())
    }

    /// Transfer out and check that exactly `amount` really left this address.
    fn send(
        token: &TokenClient,
        me: &Address,
        to: &Address,
        amount: i128,
    ) -> Result<(), PocketError> {
        let before = token.balance(me);
        token.transfer(me, to, &amount);
        let after = token.balance(me);
        if before - after != amount {
            return Err(PocketError::TransferMismatch);
        }
        Ok(())
    }

    // ------------------------------------------------------------ state changes

    /// The buyer pays the exact price and, by authorizing this call on the
    /// pocket that carries the deal fingerprint, approves that fingerprint.
    /// One payment only, and only up to the last day.
    pub fn knock(e: Env, from: Address) -> Result<(), PocketError> {
        from.require_auth();
        let cfg = Self::cfg(&e);
        let mut d = Self::load(&e);
        if d.state != State::Empty {
            return Err(PocketError::WrongState);
        }
        let now = e.ledger().timestamp();
        if now > cfg.last_day {
            return Err(PocketError::Expired);
        }
        // Save the new state BEFORE the coin transfer. If another contract is
        // called during the transfer it already sees "waiting". An error below
        // reverts everything, including this state.
        d.state = State::Waiting;
        d.from = Some(from.clone());
        d.knocked_at = now;
        d.left = cfg.price;
        Self::save(&e, &d);
        let me = e.current_contract_address();
        let token = TokenClient::new(&e, &cfg.coin);
        let before = token.balance(&me);
        token.transfer(&from, &me, &cfg.price);
        let after = token.balance(&me);
        // Count the amount that really arrived: it must be exactly the price.
        if after - before != cfg.price {
            return Err(PocketError::NotExactPrice);
        }
        Ok(())
    }

    /// The owner accepts. Checks the fingerprint and the list, then writes
    /// the dated note. If the buyer is flagged, a plain call is refused; the
    /// owner can still accept by saying `even_if_flagged = true`, and the note
    /// records the warning forever.
    pub fn open(e: Env, deal: BytesN<32>, even_if_flagged: bool) -> Result<(), PocketError> {
        let cfg = Self::cfg(&e);
        cfg.owner.require_auth();
        let mut d = Self::load(&e);
        if d.state != State::Waiting {
            return Err(PocketError::WrongState);
        }
        if deal != cfg.deal {
            return Err(PocketError::WrongDeal);
        }
        let now = e.ledger().timestamp();
        if now > cfg.last_day {
            return Err(PocketError::Expired);
        }
        let buyer = match &d.from {
            Some(b) => b.clone(),
            None => return Err(PocketError::WrongState),
        };
        let look = ListClient::new(&e, &cfg.list).look(&buyer);
        Self::check_fresh(&look, now)?;
        if look.flagged && !even_if_flagged {
            return Err(PocketError::Flagged);
        }
        let note = Note {
            from: Sender::Known(buyer),
            coin: cfg.coin.clone(),
            amount: cfg.price,
            deal: cfg.deal.clone(),
            knocked: d.knocked_at,
            accepted: now,
            list_version: look.version,
            warned: look.flagged,
            accepted_anyway: look.flagged && even_if_flagged,
        };
        d.state = State::Accepted;
        d.left = cfg.price;
        d.note = MaybeNote::Note(note);
        Self::save(&e, &d);
        Ok(())
    }

    /// Before acceptance, the buyer or the owner sends the waiting money back.
    /// It can go only to the buyer. Works before and after the last day.
    pub fn back(e: Env, by: Address) -> Result<(), PocketError> {
        let cfg = Self::cfg(&e);
        let mut d = Self::load(&e);
        if d.state != State::Waiting {
            return Err(PocketError::WrongState);
        }
        let buyer = match &d.from {
            Some(b) => b.clone(),
            None => return Err(PocketError::WrongState),
        };
        if by != buyer && by != cfg.owner {
            return Err(PocketError::NotBuyerOrOwner);
        }
        by.require_auth();
        let me = e.current_contract_address();
        let token = TokenClient::new(&e, &cfg.coin);
        let real = token.balance(&me);
        let amount = if real < d.left { real } else { d.left };
        d.state = State::Returned;
        d.left = 0;
        d.returned += amount;
        Self::save(&e, &d);
        if amount > 0 {
            Self::send(&token, &me, &buyer, amount)?;
        }
        Ok(())
    }

    /// The owner spends accepted money to any address.
    /// - Refused while the buyer is flagged, or when the list is old or broken.
    /// - Uses the real balance: if the coin's issuer took money back, only what
    ///   is really there can be spent. The note stays unchanged.
    /// - Money pushed in around the door is never spent.
    pub fn pay(e: Env, to: Address, amount: i128) -> Result<(), PocketError> {
        let cfg = Self::cfg(&e);
        cfg.owner.require_auth();
        let mut d = Self::load(&e);
        if d.state != State::Accepted {
            return Err(PocketError::WrongState);
        }
        if amount <= 0 {
            return Err(PocketError::ZeroAmount);
        }
        let note = match &d.note {
            MaybeNote::Note(n) => n.clone(),
            MaybeNote::NoNote => return Err(PocketError::NotAccepted),
        };
        if let Sender::Known(buyer) = note.from {
            let now = e.ledger().timestamp();
            let look = ListClient::new(&e, &cfg.list).look(&buyer);
            Self::check_fresh(&look, now)?;
            if look.flagged {
                return Err(PocketError::Flagged);
            }
        }
        let me = e.current_contract_address();
        let token = TokenClient::new(&e, &cfg.coin);
        let real = token.balance(&me);
        let available = if real < d.left { real } else { d.left };
        if amount > available {
            return Err(PocketError::NotEnough);
        }
        d.left -= amount;
        d.spent += amount;
        Self::save(&e, &d);
        Self::send(&token, &me, &to, amount)?;
        Ok(())
    }

    /// The owner returns what is left of an accepted payment to the buyer and
    /// closes the pocket. Works even when the buyer is flagged, and does not
    /// depend on the list. The note stays unchanged. Refused for money from an
    /// unknown sender: there is no address to return it to.
    pub fn return_to_sender(e: Env) -> Result<(), PocketError> {
        let cfg = Self::cfg(&e);
        cfg.owner.require_auth();
        let mut d = Self::load(&e);
        if d.state != State::Accepted {
            return Err(PocketError::WrongState);
        }
        let note = match &d.note {
            MaybeNote::Note(n) => n.clone(),
            MaybeNote::NoNote => return Err(PocketError::WrongState),
        };
        let buyer = match note.from {
            Sender::Known(b) => b,
            Sender::Unknown => return Err(PocketError::UnknownSender),
        };
        let me = e.current_contract_address();
        let token = TokenClient::new(&e, &cfg.coin);
        let real = token.balance(&me);
        let amount = if real < d.left { real } else { d.left };
        if amount <= 0 {
            return Err(PocketError::NothingToReturn);
        }
        d.state = State::Returned;
        d.left = 0;
        d.returned += amount;
        Self::save(&e, &d);
        Self::send(&token, &me, &buyer, amount)?;
        Ok(())
    }

    /// The owner accepts money that was pushed straight to this address.
    /// The note says "sender unknown" forever. Allowed only when the pocket
    /// holds no buyer payment and no note exists yet.
    pub fn accept_unknown(e: Env) -> Result<(), PocketError> {
        let cfg = Self::cfg(&e);
        cfg.owner.require_auth();
        let mut d = Self::load(&e);
        let allowed =
            d.state == State::Empty || (d.state == State::Returned && note_of(&d.note).is_none());
        if !allowed {
            return Err(PocketError::WrongState);
        }
        let me = e.current_contract_address();
        let token = TokenClient::new(&e, &cfg.coin);
        let real = token.balance(&me);
        if real <= 0 {
            return Err(PocketError::NoPayment);
        }
        let now = e.ledger().timestamp();
        let note = Note {
            from: Sender::Unknown,
            coin: cfg.coin.clone(),
            amount: real,
            deal: BytesN::from_array(&e, &[0u8; 32]),
            knocked: 0,
            accepted: now,
            list_version: 0,
            warned: false,
            accepted_anyway: false,
        };
        d.state = State::Accepted;
        d.left = real;
        d.note = MaybeNote::Note(note);
        Self::save(&e, &d);
        Ok(())
    }

    // -------------------------------------------------------------------- views

    /// The full note, or nothing if the owner has not accepted anything.
    pub fn note(e: Env) -> MaybeNote {
        Self::load(&e).note
    }

    /// Everything a page needs.
    pub fn status(e: Env) -> Status {
        let cfg = Self::cfg(&e);
        let d = Self::load(&e);
        let real = TokenClient::new(&e, &cfg.coin).balance(&e.current_contract_address());
        let recorded = match d.state {
            State::Waiting | State::Accepted => d.left,
            _ => 0,
        };
        let (unknown, taken_back) = if real >= recorded {
            (real - recorded, 0)
        } else {
            (0, recorded - real)
        };
        let now = e.ledger().timestamp();
        let expired = d.state == State::Waiting && now > cfg.last_day;
        let accepted_at = note_of(&d.note).map(|n| n.accepted).unwrap_or(0);
        Status {
            owner: cfg.owner,
            coin: cfg.coin,
            price: cfg.price,
            deal: cfg.deal,
            last_day: cfg.last_day,
            list: cfg.list,
            state: d.state,
            buyer: d.from,
            knocked_at: d.knocked_at,
            accepted_at,
            left: d.left,
            real,
            unknown,
            taken_back,
            expired,
            spent: d.spent,
            returned: d.returned,
            note: d.note,
        }
    }
}

#[cfg(test)]
mod test;

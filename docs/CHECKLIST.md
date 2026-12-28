# Real wallet and phone checklist

About 20 minutes. Write the device, the date and what you saw. "Failed" is a useful answer.

Start: `npm start` on the computer. For a phone on the same trusted Wi-Fi, `HOST=0.0.0.0 npm start`, then open `http://<computer-ip>:8787`. With a public link, use that instead.

## A. Phone

| # | Do this | Should happen | Device, date, result |
|---|---|---|---|
| 1 | Open the first page and press **Send stolen money to both** | 0 of 1500 against 1000 of 1500 | |
| 2 | Turn the phone sideways, scroll every page | Nothing cut off | |
| 3 | Send yourself a buyer link on WhatsApp and open it, Android | The deal text shows and matches | |
| 4 | The same on iPhone | The deal text shows and matches | |
| 5 | On that page, look at the Freighter part | It should tell you to use a computer. Freighter is a browser extension | |
| 6 | Pay as a test buyer from the phone | Money waits at the door | |

## B. Freighter on a computer, set to Testnet

| # | Do this | Should happen | Browser, date, result |
|---|---|---|---|
| 1 | New deal, owner: my Freighter wallet | One approval, three links | |
| 2 | Buyer page with a second Freighter account: get test XLM, get test dollars, pay | Money waits | |
| 3 | Take the money back | It returns, no note | |
| 4 | New deal, pay again, then accept as the owner | Green, dated note | |
| 5 | Another deal: refuse | Money returns, no note | |
| 6 | Spend 10 from the accepted pocket | 10 leaves, the rest stays | |
| 7 | Open the proof with the accept transaction | All checks green | |

## C. Things that should fail politely

| # | Do this | Should happen | Result |
|---|---|---|---|
| 1 | Set Freighter to the main network, then pay | A clear message, nothing sent | |
| 2 | Press **Reject** in Freighter | A clear message, nothing sent | |
| 3 | Pay from an account without test dollars | A clear message, nothing sent | |
| 4 | Pay with less than the price | A clear message, nothing sent | |

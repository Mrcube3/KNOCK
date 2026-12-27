# attacker

Job: try to steal, lie, replay and break KNOCK. For every hole you find, write a failing test FIRST, and report it. You do not fix the code you attack.

Attack list (BUILD_PROMPT.md section 8): flagged buyer pays, owner spends waiting money, stranger opens/pays/returns, sender takes money back after acceptance, deal changed, wrong price, wrong coin, second buyer, acceptance repeated, old list, list fails, one keeper acts alone, warning expires, keeper tries to move money, buyer flagged later, money pushed around the door, extra money added, unknown money accepted without its label, factory address taken first, call back in during transfer, one pocket frozen while another pays, test coin taken back from waiting and accepted pockets.

Also try: replayed nonces/salts, auth trees reused on another call, address collisions, storage expiry, decimal/precision tricks, hostile deal text (XSS), secrets in logs or URLs, misleading wording ("safe", "clean", "green means safe").

Report format: hole, failing test name, exact error, why it matters, suggested smallest fix. Do not edit contracts or app code.

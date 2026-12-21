# Part 1: Written questions

## 1. Describe a time the requirements were unclear. What did you do?

My routine is to first check that I really understand the problem: read the existing code and docs, try it, and write down what I think is being asked. If I am still unsure, I ask the person who knows it, with a specific question and my best guess. If the problem stays unsolved or the answer is itself vague, I take it to the whole group, so the decision is made once and in the open instead of by me alone. This assessment is a small example: the brief left details open on purpose (who may cancel without a login, whether sign-ups close when the event starts, what happens when capacity is lowered). The brief allowed questions, but these points were low-risk and easy to change, so I chose, wrote every assumption in the README with the reason, and picked the safer option for the one that matters most (a secret link per attendee, because cancelling by email alone would let anyone cancel anyone). For something I could not undo, I would have emailed the organisers first.

## 2. Tell us about a time AI-generated code was wrong or risky. How did you catch it and what did you do?

In this very app, the first version of the event-time display used `suppressHydrationWarning` to silence a mismatch between the server-rendered text and the browser. It looked correct on my machine because the server and the browser share a time zone. I caught it by starting the server with `TZ=UTC` while my browser stayed in Asia/Saigon: the page showed 3:12 AM instead of 10:12 AM, so the flag was only hiding a real bug (React keeps the server's text). I changed it to render a labelled UTC time on the server and switch to the browser's own time after hydration, then added tests that fail if the browser time is not used and that check the server output says "UTC". The README lists this and other corrections in its AI usage notes.

## 3. What is the fastest you have shipped something real? What did you choose to skip or defer to get there?

At a B2B company, the fastest was a fix I shipped in about 15 minutes, because a customer needed that capability in the product right away. I cannot name the customer or the feature because of a confidentiality agreement. I did not cut anything from the fix itself. What I deferred was the plan: as in agile prioritisation, that feature moved to the top of the backlog and the work planned for that period was pushed back to make room for it.

## 4. How do you keep quality high when AI makes it easy to produce a lot of code quickly?

I make being wrong expensive instead of trusting the output: every behaviour I care about gets a test, and then I break the code on purpose (remove the promotion step, drop a capacity guard, trust a forged `X-Forwarded-For` entry) and check that a test turns red. That check also showed me where a test would have proved nothing: the "two sign-ups race" test I had planned can never interleave inside one Node process, so I wrote a multi-process test instead and broke the locking to confirm it fails. I also run the real thing instead of a mock where it is cheap: a second database connection holding the write lock, a real SMTP server on localhost, the server under another time zone. Changes go in small commits with one purpose each, and I read what AI changed before committing, because it tends to add things I did not ask for. Anything it got wrong that I had to fix goes into the README, so a reviewer can see where I overruled it.

## Links

- GitHub: https://github.com/voduybaokhanh
- This assessment: https://github.com/voduybaokhanh/moviq-seats
- Order and inventory app (ASP.NET Core 8, Angular 17): https://github.com/voduybaokhanh/orderflow-api
- Event-driven order and payment flow (Kafka): https://github.com/voduybaokhanh/order-payment-kafka
- Microservices shop: https://github.com/voduybaokhanh/minipc-shop

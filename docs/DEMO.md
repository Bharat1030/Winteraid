# Demo script and presentation outline

## Before you present (10 minutes)

1. Reset the demo data (see the commands at the end of this file).
2. Open https://winteraid.amplify.app in a **private window** (guest view) and a normal window signed in as admin.
3. Have PowerShell open in `backend`, ready to run the race demo.
4. Check the phone view once on mobile data.

## 5-minute live demo

| Min | Do | Say |
|---|---|---|
| 0:00 | Home page | "Winter relief fails in the gaps: stock in one place, need in another, and nobody sure who is already on the way." |
| 0:30 | Guest window: Dashboard, Collection points, Shelter needs | "Anyone can see live supply and need without an account. Notice only general areas are shown." |
| 1:15 | Guest window: Volunteer | "Open needs are matched to places that have stock, and volunteers see how much they can claim." |
| 1:45 | Browser address bar: open `<API>/collection-points` | "This is the raw public API. No addresses, phones or contacts. Those are hidden at the server, not just in the interface." |
| 2:15 | Signed-in window: claim 10 blankets, then My pickups | "After claiming, I can see the full addresses, but only for the duration of my active pickup." |
| 2:45 | Click "collected", point out Cancel disappears | "Once supplies are collected, a pickup can't be cancelled. Problems go to an administrator." |
| 3:15 | **Race demo** (PowerShell) | "Twenty blankets, a shelter needing fifteen, and two volunteers each claiming twelve at the same instant." |
| 4:15 | Show the result | "One succeeds, one is rejected, stock is exactly eight. The three updates are a single DynamoDB transaction." |
| 4:30 | Architecture slide | "Amplify, API Gateway, Lambda, DynamoDB, and Cognito. All serverless." |

**Race demo command**

```powershell
cd C:\Users\palar\Desktop\winteraid\backend
$client = aws cloudformation describe-stacks --stack-name winteraid-stack --region ap-south-1 --no-cli-pager --query "Stacks[0].Outputs[?OutputKey=='UserPoolClientId'].OutputValue" --output text
powershell -ExecutionPolicy Bypass -File .\tests\demo-race.ps1 -ClientId $client -Email palariyakaran1@gmail.com
```

Expected: one `201`, one `409`, final stock `8`, shelter allocated `12`.

## Presentation outline (8 slides)

1. **Title:** WinterAid, Blanket Run. One line: "Get warm supplies where they are needed, without promising the same blanket twice."
2. **Problem:** scattered stock, uncoordinated volunteers, double-promising.
3. **Solution:** collection points, shelters, volunteers, with live matching. Screenshot of Volunteer opportunities.
4. **Architecture:** the diagram from the README, with one line per AWS service.
5. **The hard part:** the atomic claim. Show the three conditional writes and the 20 / 15 / 12+12 example.
6. **Privacy and security:** public allow-lists, private details only for owners, admins and active volunteers, JWT verified by API Gateway, roles enforced in the backend.
7. **Proof:** 101 automated checks including concurrent races, a screenshot of the race result.
8. **Impact and next steps:** SES email, map view and notifications, GSIs for scale, role approval screen.

## Likely questions

- **What if two volunteers tap at the same time?** One transaction wins, the other gets a clear `409`. Verified by an automated race test.
- **What if the network drops mid-claim?** The app retries with the same Idempotency-Key, so the claim is never recorded twice.
- **Why DynamoDB?** Conditional expressions and transactions give atomic inventory updates, on-demand pricing means no idle cost, and new item types need no schema change.
- **Is it secure?** Tokens are verified by API Gateway, roles and ownership are enforced in Lambda, public responses come from allow-lists, and tests confirm anonymous and unauthorized users get no private data.
- **What would you do with more time?** Indexes instead of scans, SES emails, notifications, and a role approval flow.

## Reset the demo data

```powershell
cd C:\Users\palar\Desktop\winteraid\backend
powershell -ExecutionPolicy Bypass -File .\tests\cleanup-test-data.ps1 -Prefix DEMO -Apply
powershell -ExecutionPolicy Bypass -File .\tests\cleanup-test-data.ps1 -Prefix TEST -Apply
$client = aws cloudformation describe-stacks --stack-name winteraid-stack --region ap-south-1 --no-cli-pager --query "Stacks[0].Outputs[?OutputKey=='UserPoolClientId'].OutputValue" --output text
powershell -ExecutionPolicy Bypass -File .\tests\seed-demo-data.ps1 -ClientId $client -Email palariyakaran1@gmail.com
```
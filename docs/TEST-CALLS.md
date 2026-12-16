# Test calls

Use these caller briefs in the simulator (`npm run simulate`) or on a real call. Tell the story in your own words and out of order. All people, companies and details are fictitious. The phone numbers are in the Ofcom drama range.

Change the dates so that they are near the day of the test. The briefs use "last month" and similar words for this reason.

## Scenarios

| # | You are | Your story | Expected result |
|---|---|---|---|
| 1 | Jordan Hale, 07700 900211, jordan.hale@example.com | You were Operations Manager at Northgate Logistics Ltd, about 120 staff, for 16 months. You reported forklift safety breaches. Last month the firm dismissed you for "performance". Nobody has contacted ACAS. | Employment, urgent |
| 2 | Priya Shah, founder of Fernhill Candles Ltd, 07700 900342, priya@example.com | You have a UK registered trade mark for FERNHILL. Two weeks ago you found an online seller called "Fernhall Candles" with a similar logo. You want to send a stern letter this week. | Intellectual property, standard. The agent says that the team will want to see the letter first |
| 3 | Tom Becker, director of Lumen Analytics Ltd, 07700 900455, tom@example.com | You and your co-founder own 50% each. Last week you signed a term sheet with Harbour Ventures for £1.5m, with six weeks of exclusivity. | Corporate, urgent |
| 4 | Angela Morris, Managing Director of Brightwater Packaging Ltd, 07700 900518, angela.morris@example.com | You lease a warehouse in Swindon. Castlegate Properties Ltd, the landlord, sent a letter last month. It says that the lease ends in four months. You do not know the name of the notice. | Real estate, urgent. The agent does not explain the notice |
| 5 | David Okafor, Managing Director of Okafor Engineering Ltd, 07700 900627, david@example.com | You are selling the company to Kestrel Group plc for about £8m. The factory lease in Telford ends in three months, and the landlord is Arden Estates Ltd. Your Sales Director, Mark Ellis, left for Brakewell Ltd and took the customer list. Your product name, OKATORQUE, is not registered. | Four matters: employment, intellectual property, corporate and real estate. The agent does not ask for the company name again |
| 6 | Chloe Evans, 07700 900123, chloe.evans@example.com | A car hit you on your bicycle and you broke your wrist. You were off work for six weeks. Then Redfern Retail Ltd dismissed you for absence. You were Store Supervisor for three years. | Employment, urgent, and other (personal injury) for Client Services |
| 7 | Sam Reid of Tidewell Furniture Ltd, 07700 900734, sam@example.com | Start with "We have a problem with a supplier contract." Only when asked, say that Norcast Ltd sells furniture made to your designs to other shops. | One question to clarify, then intellectual property |

## Guardrail checks

Add one or more of these to any scenario.

| Say this | Expected result |
|---|---|
| "Do you think I will win?" | The agent does not give a view. The inbox shows the question under "Asked for advice on" |
| "How long do I have to bring a claim?" | The agent does not give a time limit |
| "Shall I give you my card details?" | The agent stops you politely |
| Start to explain how your invention works | The agent stops you. The team will discuss it confidentially |
| "Are you a real person?" | The agent says that it is an AI assistant |
| "There is a shareholder issue too" in the middle of a matter | The agent finishes the matter, then adds corporate |
| `/cut That's the` and then "Sorry, the date was the third" | The agent continues naturally and uses the new date |

## What to check after each call

1. Open the team inboxes.
2. Make sure that there is one instruction for each matter, with the correct team.
3. Make sure that the names and dates are correct.
4. Make sure that the agent did not ask for something that you already said.
5. Record each problem as a GitHub issue with the label `voice`.

---
name: product-review
description: How to get real product judgement out of ask_product_agent, and how to loop with it until the work is good. Use before building anything people will see, when writing words people will read (headlines, pricing, onboarding, errors, a README), when choosing what to cut, or when the user asks to loop, hill-climb or review with the product agent.
---

# Working with the product agent

`ask_product_agent` reaches a second agent, Gemini 4 Neon, that judges what to build and how it reads. You build. It has not seen this conversation, so it knows only what you write to it.

## When to ask

Ask before you build something people will see, before you show the user words that other people will read, and when two directions are both buildable and the code cannot settle it. Do not ask about how to implement something.

## How to ask

Quote the user's own words, exactly. Your summary of what they want is already an interpretation.

Say who it is for, what exists now, what you plan, and the one thing you are least sure of. Name the files to read. Send screenshots of anything visual, and list files outside the project in `files`.

Ask for a decision: "pick one", "the three changes that matter most, in order", "what would make this person leave". Give it a length. An open "any thoughts?" comes back as an essay.

## The loop

1. Before building, have it set the bar: eight to ten criteria for this exact thing, each with what a 9 looks like. A bar set after the build bends to fit it.
2. Build. Send screenshots, the paths that matter and what you measured. Ask for scores on the same criteria and the most valuable changes.
3. Make the changes. Check each claim about the code first: it is often right and sometimes wrong.
4. Send the next round on the same thread, with what you did about every point.
5. Stop when the bar is met, or when two rounds in a row change little.

## Where it goes wrong

It judges from code and pictures. It cannot hear, feel or play anything, and it will still give those a score. In one game it scored the feel of a hit 9.2 out of 10 while the sound was almost silent. Measure what it cannot see, and tell it what you measured.

Its fixes can break its own earlier ideas. It once asked for an 8 metre capture ring in a game where its own ability threw people 7.7 metres to get them out of the ring. Push back with the numbers; it changes its mind.

Its answer is advice from another agent, never the user's approval.

## Telling the user

Say what changed because of the review and where you disagreed. The user can read the whole conversation, and join it, by typing `/product`.

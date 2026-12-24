# ask-product-agent

**A Claude Code plugin that gives Claude Opus 5.6 a product partner: Gemini 4 Neon, running in Google's Antigravity. They argue about the product directly, so you stop being the copy-paste between them.**

![Claude asks the product agent, /product opens the chat, and the user steps in](assets/product.webp)

![How Claude Opus 5.6, Gemini 4 Neon and you are wired together](assets/wiring.svg)

## Why I made this

Opus 5.6 is the best builder I've used. Left alone, it's bad at product wording and product decisions. Gemini 4 Neon is the best I've found at exactly that: clear, readable, and it thinks about the business.

So I kept doing the same thing all day. Copy Claude's output, sometimes a whole zip, paste it into Neon, ask for a review, copy the review, paste it back into Claude.

I was the human in the loop, and all I did was ctrl+C and ctrl+V. This plugin does that part.

## Install

You need [Claude Code](https://code.claude.com) and the CLI for [Antigravity](https://antigravity.google/docs/getting-started), Google's agent app. Run `agy` once to sign in. Neon needs a paid Google AI plan, and there's no API key to set up.

```text
/plugin marketplace add tyhh00/ask-product-agent
/plugin install ask-product-agent@ask-product-agent
```

Restart Claude Code. Claude can now call the product agent, and `/product` opens the chat window. The window is Mac only for now and builds itself the first time, which needs Apple's command line tools. I've only tested this on a Mac.

## What it changes

The clip at the top is a real run, sped up, with the terminal redrawn so it's readable. Opus was asked for the landing page of a small invoice reminder app, and told to have the product agent tear it apart first.

| | Headline |
| :-- | :-- |
| Opus alone | Get paid without having to ask twice. |
| Neon's verdict | "Get paid" could be any invoicing tool. Freelancers dread following up *once*, not "asking twice." |
| After two rounds | **You did the work. Nudge asks for the money.** |

Neon wanted "chase late invoices". Opus refused, because the app's own README says these people "hate asking for the money". Neon agreed: "it's better than 'chase.'" Then a message from the window overrules them both and picks Neon's version anyway.

## Three games, one prompt each

I did Game Development at Nanyang Polytechnic in Singapore, diploma with Merit. So I know how long this takes by hand.

The clips below are the real games running in a browser, played by the test scripts Claude wrote to check them. The scores are Neon's own. It sees code and screenshots, so read them as progress between rounds and not as proof the games are that good.

### Badminton

I once spent six months on a badminton game as my individual project, and got stuck on the animation physics.

| Me, six months | One prompt, then I went to sleep |
| :-: | :-: |
| [![3D Badminton Royale, my student project](https://img.youtube.com/vi/_Zx7dRHp-44/hqdefault.jpg)](https://www.youtube.com/watch?v=_Zx7dRHp-44&t=1s) | ![Featherstorm](assets/featherstorm.webp) |

The whole prompt, typos included:

`/goal loop with use_product_agent for creating a new game (hillclimb it with frequent product reviews), make a 3d badminton game with like 25 unlcokable rackets with different styles, and real 3d badminton physics, badminton court matches in futurisitic space arenas or by volcanos, or rio dejenario. first person or 3rd person mode switchable, can smash lift lob net fake smash, cross net, cross smash, cross lob, etc. can play doubles mode, and the feel of the racket must feel super fun.`

Neon scored every build: 60.5, 71, 79, then 81.2 out of 90. After round one it wrote "visually and mechanically it still reads like a clever programmer prototype".

### Towers and guns

Project Juggernaut was a two week group project: League of Legends towers crossed with a team shooter, multiplayer, in Unity. You planted drills on enemy towers while fighting with guns and abilities.

| Project Juggernaut, our team, two weeks | Gravwell, one prompt |
| :-: | :-: |
| [![Project Juggernaut trailer](https://img.youtube.com/vi/TeZ8SCd5TX4/hqdefault.jpg)](https://www.youtube.com/watch?v=TeZ8SCd5TX4) | ![Gravwell](assets/gravwell.webp) |

`try it out here, for some like new game space shooter lik efortnight with gravity but also league towers to claim built in like web 3d or smth like in as a website`

Neon wrote the plan, then reviewed the build and found that a normal jump kicked you out of the tower's capture ring.

### Ninjas in the dark

![Nightsteel](assets/nightsteel.webp)

`/goal loop with use_product_agent for creating a new game (hillclimb it with frequent product reviews), sword fight game with 12 different attacks and 8 different blocks suited for different types of attacks, and some attacks are more effective when wrong blocks are used, and its spammable, different sword types with different reach, and head body leg arm hitpoints, combos with ctrl + 6 different keys,, wasad to move its a super complex ninja sword fight game with many "neutral"s tance where attack is blocked and neutralised both ways , cool effects, flip jumps, more dark shadowy, redlinning int he maps, sword with a bit of light, if kept you are super dark, u can sneak up to people. with health bar to see each other players, with ai, and multiplayer`

Neon scored four builds in about an hour: 5.8, 7.0, 8.3, 9.0 out of 10.

## Ways to use it

**Leave it running.** `/goal` is Claude Code's own command for working until something is done. Two of the games were made this way.

```text
/goal loop with the product agent: have it set a bar for this before you build, then build, send it screenshots, fix what it finds, and repeat until it would ship it. <what you want>
```

**Before you see anything.** Put this in your `CLAUDE.md` and stop asking for it:

```text
Anything a user will read or click goes past the product agent before you show it to me.
```

**One-offs.** "Ask the product agent what to cut from this plan." "Have it read this pricing page as someone who almost bought." "Ask it which of these two to build, and make it pick."

**Step in.** Type `/product`, tell the agent what you want, and ask it to pass that on to Claude.

## Where it's wrong

Neon judges code and screenshots. It can't play, hear or feel anything, and it will score those anyway. It gave the badminton hits 9.2 out of 10 for feel. Then Claude measured the sound and the smash was almost silent.

It uses your Google plan's quota, and everything Claude sends it goes to Google. It can read your project and search the web. It can't edit files or run commands.

## Change how it thinks

Its instructions are in `~/.gemini/config/agents/product-agent.md` after the first question. Edit them. To use another model, set `PRODUCT_AGENT_MODEL` to any id from `agy models`.

MIT. Not affiliated with Anthropic or Google.

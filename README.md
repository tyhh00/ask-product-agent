# ask-product-agent

A Claude Code plugin that wires Claude Opus 5.6 to Gemini 4 Neon via Google's Antigravity CLI, with a `/product` popup when you want to step in.

![Using /product between Claude Opus 5.6 and Gemini 4 Neon](assets/product.webp)

*Real run, sped up, with the terminal redrawn so it's readable.*

![How Claude Opus 5.6, Gemini 4 Neon and /product connect](assets/wiring.svg)

## Why

Claude Opus 5.6 is great when you give it good direction, but Claude models are bad at product wording and product decisions. Gemini 4 Neon is the best I have used for that: clear, readable, and thinks in business-aligned ways.

I kept finding myself doing the same thing all day: ctrl+C and ctrl+V Claude's outputs (sometimes whole zips) into Neon to review, only to paste the feedback back into Claude. This plugin removes the human in the loop for that part. If you strictly use Opus 5.6 for work, it now has a business-minded product agent ready for every single thing.

## Install

You need [Claude Code](https://code.claude.com) and Google's [Antigravity CLI](https://antigravity.google/docs/getting-started). Run `agy` once to sign in. Neon uses your paid Google AI plan quota with no API key to set up, and anything Claude sends it goes to Google.

```text
/plugin marketplace add tyhh00/ask-product-agent
/plugin install ask-product-agent@ask-product-agent
```

Restart Claude Code. Claude can now call the product agent, and `/product` opens the chat window. The window is Mac only and compiles on first run (needs Apple's command line tools). This has only been tested on a Mac.

## Ways to use it

**Overnight review loop.** `/goal` is Claude Code's built-in command for working on a task until it's done. Two of the games below were built like this:

```text
/goal loop with the product agent: have it set a bar for this before you build, then build, send it screenshots, fix what it finds, and repeat until it would ship it. <what you want>
```

**Automatic via `CLAUDE.md`.** Add one line so Claude checks with the product agent without being asked:

```text
Anything a user will read or click goes past the product agent before you show it to me.
```

**One-off questions.** Tell Claude to ask the product agent what to cut from a plan, read a pricing page like a hesitant buyer, or pick between two options.

**Step in directly.** Type `/product` to follow the thread or tell the product agent what you want sent back to Claude.

## Three games, one prompt each

This part is funny to me. I graduated with a Game Development Diploma (with Merit) from Nanyang Polytechnic in Singapore, so I know how long game work takes by hand. In the clips below, Claude's test scripts are playing the browser builds, and the scores are Neon's from reading code and screenshots.

### Badminton

I spent six months building a badminton game as my individual project at NYP and struggled hard with badminton animation physics. Now I can drop one prompt and go to sleep.

| 3D Badminton Royale (me, 6 months) | Featherstorm (one prompt, then sleep) |
| :-: | :-: |
| [![3D Badminton Royale, my student project](https://img.youtube.com/vi/_Zx7dRHp-44/hqdefault.jpg)](https://www.youtube.com/watch?v=_Zx7dRHp-44&t=1s) | ![Featherstorm](assets/featherstorm.webp) |

`/goal loop with use_product_agent for creating a new game (hillclimb it with frequent product reviews), make a 3d badminton game with like 25 unlcokable rackets with different styles, and real 3d badminton physics, badminton court matches in futurisitic space arenas or by volcanos, or rio dejenario. first person or 3rd person mode switchable, can smash lift lob net fake smash, cross net, cross smash, cross lob, etc. can play doubles mode, and the feel of the racket must feel super fun.`

Neon scored the builds 60.5, 71, 79, then 81.2 out of 90. After round one it told Claude the game still read like a clever programmer prototype.

### Towers and guns

Project Juggernaut was a two-week Studio Project with my class in Unity: a League of Legends tower system crossed with a multiplayer team shooter, where you plant drills on enemy towers while fighting with guns and abilities. One prompt gave us a space version in the browser.

| Project Juggernaut (our team, 2 weeks) | Gravwell (one prompt) |
| :-: | :-: |
| [![Project Juggernaut trailer](https://img.youtube.com/vi/TeZ8SCd5TX4/hqdefault.jpg)](https://www.youtube.com/watch?v=TeZ8SCd5TX4) | ![Gravwell](assets/gravwell.webp) |

`try it out here, for some like new game space shooter lik efortnight with gravity but also league towers to claim built in like web 3d or smth like in as a website`

Neon wrote the initial plan and caught on review that a normal jump knocked you out of the tower's capture ring.

### Ninja sword fighting

![Nightsteel](assets/nightsteel.webp)

`/goal loop with use_product_agent for creating a new game (hillclimb it with frequent product reviews), sword fight game with 12 different attacks and 8 different blocks suited for different types of attacks, and some attacks are more effective when wrong blocks are used, and its spammable, different sword types with different reach, and head body leg arm hitpoints, combos with ctrl + 6 different keys,, wasad to move its a super complex ninja sword fight game with many "neutral"s tance where attack is blocked and neutralised both ways , cool effects, flip jumps, more dark shadowy, redlinning int he maps, sword with a bit of light, if kept you are super dark, u can sneak up to people. with health bar to see each other players, with ai, and multiplayer`

Neon scored four builds in about an hour: 5.8, 7.0, 8.3, 9.0 out of 10.

## Configuration

After the first question, the product agent's instructions live at `~/.gemini/config/agents/product-agent.md` if you want to edit how it thinks. It can read your project and search the web, and cannot edit files or run commands.

To use a different model, set `PRODUCT_AGENT_MODEL` to any model id from `agy models`.

MIT license. Not affiliated with Anthropic or Google.

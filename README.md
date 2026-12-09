<!-- nombre por decidir -->
# A test for voice agents, with Chilean audio

It calls your ElevenLabs voice agent with audio of Chilean speakers, reviews each call and gives it a score from 0 to 100, with the moment and the layer where it failed.

## The problem

Companies put voice agents on their phone lines after testing them by hand, with the voice of whoever built them, from their own desk. The best agent measured gets the dictated detail wrong in 4 out of 10 calls, and every percentage point of failures that nobody sees costs more than US$1 million a year in the US and more than US$100,000 in Chile, per 100,000 calls a month. In Chile, the government already answers its phones with voice agents. The first thing they ask for is an exact detail, the RUT (Chile's national ID number), and we found no one who measures whether they understand the person dictating it.

- **This is how they are tested today.** "Every time I called our voice agent myself, it behaved." ([Marcus Chen, dev.to](https://dev.to/realmarcuschen/the-friday-before-we-shipped-the-voice-agent-i-went-looking-for-500-callers-who-did-not-exist-46el), July 2026). "We were sick and tired of manually call-testing our voice agent 50 times before every release." ([Bluejay, Y Combinator](https://www.ycombinator.com/launches/NY0-bluejay-quality-assurance-for-ai-voice-agents), 2025; Bluejay sells voice testing).
- **4 out of 10.** The best agent measured gets the detail right in 60.3% of normal calls ([Sierra, τ-Entity](https://sierra.ai/blog/tau-entity-can-voice-agents-get-the-details-right), 22 October 2026). These are simulated calls in six languages, Spanish among them, with no Chilean data.
- **More than US$1 million and more than US$100,000.** This is our own estimate, not a measurement: US$1.15 million a year in the US and US$122,000 in Chile. It adds up two things. One, rescuing the call with a person: US$6.91 in the US ([ContactBabel, 2024](https://assets.ringcentral.com/us/report/us-dmg-2024.pdf)) and about US$2.14 in Chile, with data from Chile's tax service, the [SII](https://www.sii.cl/sobre_el_sii/estadisticas_de_empresas.html). Two, the customer spending 5% less for a year, the way Uber riders spent less after a late trip ([Halperin, Ho, List and Muir, NBER, 2019](https://www.nber.org/papers/w25676.pdf)).
- **The government already answers with voice agents.** The Treasury's (Tesorería) agent handled more than 43,000 calls during the 2025 income tax season (Operación Renta) and resolved 60% without help ([Portal Innova](https://portalinnova.cl/?p=251262), 23 July 2026, using the vendor's figures).

## What's included

1. **A ready-made test.** The Chile pack, in `packs/cl-base/`: 100 cases. The RUT has 16; money, dates, phone, name and email, giving out a detail and answering a question have 14 each. That is 28 phrases, each in three audio versions (desk, phone and noise), plus 16 cases the agent must not accept or make up, such as a RUT with a wrong check digit or an email with no @ sign. The Chilean idioms are built into the phrases: "Ya po, anote…" ("OK then, write this down…"), "¿cuántas lucas tengo que pagar?" ("how many thousand pesos do I have to pay?"). The pack includes the text of each phrase; you generate the audio yourself, once, when you start.
2. **A guide to build your own.** The playbook further down and the template in `packs/plantilla/`.
3. **A comparison, already done.** The website in `web/` shows the same agent in 14 configurations, changing one variable at a time, with its score and its speed.

What we have measured so far, with 60 calls to test agents, synthetic voices and one run per case: 55 passed, 4 failed and 1 was unclear. The failures started in listening and depended on how the detail was dictated: the RUT in groups, the phone number in pairs and the surname spelled out. The idioms did not make any call fail: 12 out of 12.

## How it evaluates

Each case is one call: the agent greets, the customer says their phrase and the agent replies.

- **A judge decides whether the call met its goal.** It is a language model: it reads your agent's system prompt and the full call, and answers pass or fail, with its reason. Before judging, it takes a check on calls that are already labeled. If it gets one wrong, it judges nothing.
- **Code checks the details the customer dictates:** RUT, amount, date, time, phone, name and email. It reads them from what the agent said, also when said in words ("dieciocho millones setecientos…", "eighteen million seven hundred…"), and passes the result to the judge. A partial RUT does not count as a detail. A detail recorded wrong does not fail the call on its own: the judge decides.
- **Three out of three.** Each case runs three times and passes only if it passes all three.
- **Score from 0 to 100,** with its margin: it is the percentage of cases passed. With 100 cases, a 37 means "between 28 and 47", and two agents less than about 13 points apart come out tied. The label: Listo para producción (production-ready, 90 to 100), Casi listo (almost ready, 75 to 89), Sirve para demo (good for a demo, 50 to 74) and Reprobado (failed, 0 to 49).
- **Three levels, always in this order.** First, whether it passed. Second, how it did at each moment: the greeting, which is measured in every call, and the RUT, money, dates and so on. Each moment shows what the agent did on the first try (got it right, asked to repeat or got it wrong) and whether it was right in the end. Third, in the cases that failed, the first layer that broke: Escuchar (listening), Turnos (turn-taking), Entender y responder (understanding and responding) or Hablar (speaking). The layers your agent does not let you see show up as "sin evaluar" (not evaluated).
- **Response speed, separately.** It does not change the score. It is measured from the moment the customer's voice ends to the agent's first audio. The reference is 0.5 s, as proposed by ElevenLabs.
- **Compare only within the same test.** A score with your own cases carries the label "pack propio" (custom pack).

## Getting started

You need:

- Node 22.18 or newer. It runs TypeScript directly, with no build step.
- ffmpeg, to prepare the audio.
- Your agent's ID in ElevenLabs and its system prompt, exactly as it is configured.
- An ElevenLabs key to generate the voices and an Anthropic key for the judge.

Everything runs with `node` from the cloned repository. Do not use `npx`: the package name is not decided yet.

```bash
git clone <repository url>
cd <repository folder>
npm install
```

**1. Generate the pack's audio, once.** The first and last steps are free and do not use the network. The middle one generates the voices: it spends ElevenLabs credits, on the account that owns the key. It does not generate again an audio file that already exists.

```bash
node herramientas/preparar-audios.ts lista packs/cl-base
TOCAR_ELEVENLABS=si ELEVENLABS_API_KEY=... node herramientas/voces.ts packs/cl-base/audio/voces.json packs/cl-base/audio/limpio
node herramientas/preparar-audios.ts degradar packs/cl-base
```

**2. Hand over the system prompt.** Paste it, exactly as it is, into `mi-agente/prompt.md`. The judge reads it with every call: it is the yardstick your agent is measured against. You do not write expected answers.

**3. Call your agent.** It spends ElevenLabs credits, on the account that owns the agent. Without `LLAMADAS_REALES=si`, the kit calls no one. If the run stops, run it again: it does not repeat the calls it already made.

Your agent takes 72 cases, three calls each: 216 calls. These are the ones where the customer dictates: RUT, money, dates, phone, name and email. Giving out a detail and answering a question do not run, because they ask about the fact sheet of the sample telco, which your agent does not know. With `--momentos` you choose by hand which ones it takes.

```bash
LLAMADAS_REALES=si node kit/cli/llamar.ts \
  --pack packs/cl-base \
  --agente <your agent id> \
  --prompt mi-agente/prompt.md \
  --corrida corridas/mi-agente \
  --tope-creditos 3000
```

`--tope-creditos` is required: the kit does not open a call if that call could take it over the cap. The platform charges about 485 credits per minute of connection, so 216 calls of 20 to 30 seconds come to between 35,000 and 52,000 credits. Start with a small cap, check that everything works and raise it.

**4. Have the judge review each call.** It uses the Anthropic API, with your key. It does not judge again a call that already has a verdict.

```bash
ANTHROPIC_API_KEY=... node kit/cli/juzgar.ts --corrida corridas/mi-agente
```

**5. Read your score.** It is free and does not use the network. You can repeat it whenever you want. It leaves `resultados.json` in the run folder.

```bash
node kit/cli/informar.ts --corrida corridas/mi-agente
```

In PowerShell, the variables go first, on their own line (`$env:LLAMADAS_REALES="si"`, `$env:ANTHROPIC_API_KEY="..."`), and each command goes on a single line.

What your agent gives out or answers, you evaluate with your own pack.

## Build your own pack: the playbook

1. Name one person who knows the business as the owner of the criteria.
2. Gather 100 varied calls. Read 30 yourself and write down, in your own words, what failed.
3. Group the notes into 5 to 10 failure types and write in one sentence what a bad call is.
4. Draw your flow as steps and write down the goal of each one: take a detail, capture several, give one out or answer a question. In each bad call, mark the first step that failed, and count.
5. Choose the two steps with the most failures and your critical details: the ones that cost money or trust if they go wrong.
6. Copy the template: `node kit/cli/init.ts mi-pack`. Paste your agent's system prompt into `prompt-del-agente.md`, what it knows into `ficha.md` and your steps into `pack.yaml`.
7. Turn each failure into a case, one file per case in `casos/`: why the customer is calling, what they say exactly as it is said out loud, the details they dictate and its severity. You do not write the answer: the judge works it out from your system prompt. For each step, four phrases with desk, phone and noise audio, and at least one case your agent must not accept or make up. You generate the audio with the same tools or record it yourself. No data from real people.
8. Use the kit's checkers: RUT, amount, date, time, phone, name and email. If you are missing one, it goes in `kit/correctores/`, with examples that pass and examples that fail.
9. Check the pack before calling: `node kit/controles/revisar-pack.ts mi-pack`.
10. Run it twice without changing anything. Read every red result and fix first the ones that are the test's fault.
11. Set the gate and add it to your CI. It fails if a critical case does not pass, if the score drops below the minimum or, with `--base`, if the new version scores worse than the previous one:

    ```bash
    node kit/cli/gate.ts corridas/mi-pack/resultados.json --minimo=75 --pack=mi-pack --base=<resultados.json from the previous version>
    ```

12. Change one thing at a time. Every week, read 20 new calls and add each failure as a case.

Steps 1 to 5 take a morning; steps 6 to 10, an afternoon.

The template's steps, field by field, are in [`packs/plantilla/README.md`](packs/plantilla/README.md). The 100 cases in `packs/cl-base/casos/` use the same format and work as examples. Your pack runs with the same command:

```bash
LLAMADAS_REALES=si node kit/cli/llamar.ts \
  --pack mi-pack \
  --agente <your agent id> \
  --prompt mi-pack/prompt-del-agente.md \
  --corrida corridas/mi-pack \
  --tope-creditos 3000
```

A score with your own cases is for comparing versions of your agent, not for comparing it with another team's.

## The 14-configuration comparison

The same agent, one variable at a time, to see how much the score and the speed change before you choose a prompt and a model. The baseline: simple prompt, Haiku, normal turn-taking and running directly on ElevenLabs. Each prompt, simple and detailed, has seven:

| Configuration | What changes | Compared with |
|---|---|---|
| Base | Nothing | — |
| Turno apurado (eager turn-taking) | Turn-taking speed | Base |
| Turno paciente (patient turn-taking) | Turn-taking speed | Base |
| Haiku por el proxy (Haiku through the proxy) | Goes through our own proxy | Base |
| Sonnet, Inkling and Mistral | The model, through the same proxy | Haiku por el proxy |

Audio is not a configuration: in all of them, each phrase comes with desk, phone and noise audio.

The website opens directly in the browser, with no server or build: `web/index.html`. Until there are real runs, its figures are marked "Dato de ejemplo" (sample data). To load runs:

```bash
node kit/cli/informar.ts --todas corridas --salida resultados
node kit/cli/exportar.ts resultados --destino=web/datos
```

## What version 0.1 does not do

- It only evaluates ElevenLabs agents.
- It calls over the internet, not over a phone line: the phone audio is simulated.
- It only includes the Chile pack.
- It has no cases for districts (comunas) and streets, the full form or the sales greeting.
- It reads the conversation, not what the agent stores internally. Tool calls are saved and shown to the judge, with no checkers of their own.
- The full wifi-outage call runs separately and does not count toward the score.
- There is no public leaderboard.

## How the kit is tested

No network and no credits: the tests use a fake local agent and a fake judge.

```bash
npm test
```

All of them, as in CI:

```bash
node --test "kit/**/*.test.ts" "herramientas/**/*.test.ts" "configuraciones/**/*.test.ts" "proxy/**/*.test.ts" "despliegue/**/*.test.mjs"
```

# Good Evening, Murderers

Redesign handoff for Claude · December 6, 2026

**Good Evening, Murderers** is the game title. Mothwick Manor is still the setting, Lord Mothwick is the host whose death starts the game, and Graves is the butler who narrates it. The redesign makes the manor a crooked cartoon stage with caricatured guests, warm paper, bold ink contours and exaggerated reveal timing. The theatrical, mischievous tone draws on [13 Dead End Drive](https://winning-moves.com/product/13deadenddrive.asp).

## File map

- [client/src/styles.css](../packages/client/src/styles.css) defines the shared palette, fonts, tilted wordmark, raised buttons, focus states, notices, reconnect banner and motion preference. [ui.tsx](../packages/client/src/ui.tsx) provides the wordmark, role tokens and loading screen.
- [Host.tsx](../packages/client/src/Host.tsx) and [tv.css](../packages/client/src/tv.css) pair the QR code, join address and room controls with the illustrated manor and a guest roster sized for up to 16 portraits. Sound controls sit outside the play area.
- [Show.tsx](../packages/client/src/Show.tsx) and [tv.css](../packages/client/src/tv.css) apply phase-specific backgrounds and put Graves's portrait next to his lines. The parlour has an illustrated felt table and read-out ballot arrows. Nightfall changes the light, the role cards deal themselves, and the cellar door rattles and swings open using a crop of the door painted in `cellar.webp`. The server's phase clock still drives the tutorial, readout, reveal and associated sound cues.
- [Play.tsx](../packages/client/src/Play.tsx) and [phone.css](../packages/client/src/phone.css) turn the join form into an illustrated invitation and reorganize the phone lobby around the character editor and sticky room controls.
- [GameControls.tsx](../packages/client/src/GameControls.tsx) and [phone.css](../packages/client/src/phone.css) provide illustrated chapter panels, raised selection buttons and a stamped role envelope. Holding the envelope by touch, mouse, Space or Enter mounts the private text and, on the full-size card, its illustrated token. Release and loss of focus close it.
- [avatar.tsx](../packages/client/src/avatar.tsx) and [avatar.css](../packages/client/src/avatar.css) replace the procedurally drawn costumes with painted portraits. A sketch appears as a small paper insert on its portrait, with a separate drawing pad, live preview, Undo and Clear drawing. The existing `Avatar.body` keys and `Avatar.face` coordinates go over the same wire format.
- [index.html](../packages/client/index.html), [main.tsx](../packages/client/src/main.tsx), the [client manifest](../packages/client/package.json) and [lockfile](../package-lock.json) carry the new browser title, theme color, and locally bundled Fraunces and Source Sans 3 fonts. [server.ts](../packages/server/src/server.ts), [server main.ts](../packages/server/src/main.ts), the [README](../README.md) and [game design](DESIGN.md) use the new title.

## Artwork

Production images live under [packages/client/public/art](../packages/client/public/art). The built-in ImageGen tool made five independent illustrations, a cast sheet and a role-token sheet. The illustrations were encoded as WebP. The cast sheet was cropped into sixteen 256 × 256 WebPs, with each file named for its existing `AvatarBody` key. The painted manor replaces the old `client/src/manor.svg` silhouette.

- `manor.webp` is the moonlit exterior for the TV lobby, night, loading screen and phone invitation.
- `parlour.webp` is the candlelit sitting room behind the discussion and voting scenes.
- `morning.webp` is the garden and fountain for morning.
- `cellar.webp` is the lantern-lit entrance for the verdict.
- `graves.webp` is the butler's portrait on the TV and the phone tutorial.
- `cast/*.webp` provides the player portraits in both interfaces. `sleuth.webp` depicts the Gamekeeper, the display name for the existing `sleuth` costume.
- `roles/*.webp` provides five 192 × 192 illustrated role tokens. These are the candlestick, magnifier, doctor's bag, pie server and top hat.

## Implementation notes

- `/host` remains the TV and `/` remains the phone. Room codes, saved seats, role visibility, controls, audio, timings and recordings still use their existing paths. The `gbb` workspace and local storage identifiers are kept for compatibility.
- CSS presentation runs from the public phase and existing reveal stage on the TV. Phone motion runs from its phase, selected control or held card. The shared reduced-motion rule removes animation and transitions while the game continues on the server clock.
- [bots.ts](../packages/server/src/bots.ts) assigns each illustrated costume a practice bot name. [room.ts](../packages/server/src/room.ts) chooses the costume first and adds a number if a guest already uses the name.

## Review pass

A design review of the first build changed the following. The rules behind the changes are listed in [the design doc](DESIGN.md), section 9.

- **TV type did not grow with the screen.** Labels sized in `rem` stayed at desktop sizes, so at 1080p the "Join on your phone" label was 12.5px and guest names under 15px, with wide empty margins around the lobby. [main.tsx](../packages/client/src/main.tsx) now marks the page as TV or phone, and [tv.css](../packages/client/src/tv.css) scales the root font with the screen. The lobby rules that used to apply only to short screens are the landscape default, and the smallest labels were raised.
- **Backdrops competed with the content.** The parlour, vote, cellar and credits scenes dim their painting; the cellar also blurs it, because it is the same painting as the framed door in front of it.
- **The parlour ring.** The table is slightly smaller so the names under the far seats clear its rim, and bot speech bubbles stay over the felt, where they used to cover neighbours' names at a full table.
- **The credits** show larger portraits, mark the Killers with a strong border and fill, and use the painted role tokens. Emoji role icons are gone everywhere; `RoleTag` in [ui.tsx](../packages/client/src/ui.tsx) is the one way a role is written.
- **The held role card** no longer changes colour for Killers.
- **The character menu** greys and dashes characters other guests have taken. The drawing pad says "Draw a face here" while it is empty.
- **Phone fixes.** The playtest rating buttons and the flag form's buttons had no layout rule (`.row`) and are spaced again. On a 320px screen the player's name was cut to two letters by the chapter label, which now gives way first.
- **Loading.** The TV fetches the scene paintings while guests are joining. A guest whose look has not arrived yet shows an empty frame, where the old fallback briefly showed the Gent's portrait.
- **Contrast.** Three labels on the paper cards were below 4.5:1 and were darkened.

## Verification

- `npm run build`, `npm run typecheck` and all 65 automated tests passed on Node 24. The socket tests cover the full bot cast and name collisions with human guests.
- A live Chromium session used the built client and Socket.IO to join, draw an avatar, reload into the same seat, skip the tutorial, hold and release a role card, pick at night, vote, see the cellar verdict, and finish and restart the game with practice bots.
- Chromium checks covered 320px and 390px phone layouts, touch and keyboard holds, reduced motion, and a full 16-seat TV lobby. A separate phone session exercised the ghost roster after elimination. All 16 bot names were checked against their portraits in the TV lobby and the surviving names were checked again in the parlour.

## ImageGen prompts

Production prompts are preserved below for future art in the same style. The art references live in the repo with the client.

<details>
<summary>Mothwick Manor</summary>

```text
Use case: illustration-story. Asset: main landscape artwork for an original comic haunted-manor party game. Wide 3:2. Mothwick Manor, a wildly crooked Edwardian red brick estate. A leaning octagonal turret squints over one side of its steep violet roofs, whose three crooked gables look almost like eyebrows. The warmly glowing arched stained-glass entrance dominates the middle, crooked chimneys and a few twinkly yellow shutter windows. Curving cobblestone path, a pair of cross-eyed stone owl finials, calligraphic red foliage, tufts of fog curling along the gardens. Full buttermilk moon low in the upper right. Silhouette instantly recognizable from across a room. Keep the house centered and its core near the center so it works as a crop for a vertical invitation. No people. Art direction: an original hand-drawn 2D cartoon illustration with the craft of a richly printed 1990s tabletop game. Bold hand-inked dark brown contours, delightfully crooked silhouettes, clear big shapes, energetic strong poses in inanimate architecture, opaque painted gouache flats with lightly stippled screenprint grain, occasional paprika red and chartreuse with deep petrol teal, plum purple, amber and warm cream. Punchy color separation, stage-set depth, playful spooky slapstick. Stylized, charismatic and whimsical. Full bleed, no frame, no text, no letters, no logo, no interface. Original set design and props.
```

</details>

<details>
<summary>The parlour</summary>

```text
Use case: illustration-story. Asset: wide 3:2 comic backdrop for the residents' parlour at the peculiar Edwardian Mothwick Manor. Straight-on view from the front of the room, as if looking at a fun miniature stage set with crooked timber paneling, a wonky mantel, a chandelier that looks like it is trying very hard to stay attached, a squashy curved oxblood chaise, velvet wine-purple curtains with tassels, and an assortment of heavily tilted paintings of very distinguished dogs. Fire glows amber, warm in the dark wood with rich muted teal, plum and paprika accents. Most furniture and framing at the left and right, restful midtone floor/center for game overlays. No people. Art direction: an original hand-drawn 2D cartoon illustration with the craft of a richly printed 1990s tabletop game. Bold hand-inked dark brown contours, delightfully crooked silhouettes, clear big shapes, energetic strong poses in inanimate architecture, opaque painted gouache flats with lightly stippled screenprint grain, occasional paprika red and chartreuse with deep petrol teal, plum purple, amber and warm cream. Punchy color separation, stage-set depth, playful spooky slapstick. Stylized, charismatic and whimsical. Full bleed, no frame, no text, no letters, no logo, no interface. Original set design and props.
```

</details>

<details>
<summary>The cellar</summary>

```text
Use case: illustration-story. Asset: 3:2 landscape view of the cellar door of a ludicrous fictional haunted manor. Single closed wooden door faces camera exactly head-on and centered. The straight central door shape spans about x=34% to 66% and rises y=11% to 83% of the entire image. Simple classic round-top arch over vertical planks, all contained within those dimensions, yellow iron strap hinges, an oversized knocker with raised eyebrows, comically flimsy charcoal latch. The chunky irregular stone arch and two shaped lantern pools are outside the door boundary. Uneven barrel and slightly off-kilter corked bottles on either side, spiderweb in a corner. Brass and lantern light gradates into warm shadows at edges. Clear contrast so the door shape is easy to crop into an animated game prop. No people. Art direction: an original hand-drawn 2D cartoon illustration with the craft of a richly printed 1990s tabletop game. Bold hand-inked dark brown contours, delightfully crooked silhouettes, clear big shapes, energetic strong poses in inanimate architecture, opaque painted gouache flats with lightly stippled screenprint grain, occasional paprika red and chartreuse with deep petrol teal, plum purple, amber and warm cream. Punchy color separation, stage-set depth, playful spooky slapstick. Stylized, charismatic and whimsical. Full bleed, no frame, no text, no letters, no logo, no interface. Original set design and props.
```

</details>

<details>
<summary>Morning garden</summary>

```text
Use case: illustration-story. Asset: landscape painted 2D backdrop of the garden at the same original wacky Edwardian manor. Wide 3:2 miniature stage, soft apricot morning light and sleepy lilac haze, crooked garden wall and droopy ivy, a burgundy-brick gable and crooked blue-violet turret behind it, absurdly neat moss topiary with an uneven haircut and an off-kilter stone owl fountain in the foreground. The owl is pursing its beak with one dainty trickle into scalloped stone, as though it resents having to be up so early. Cute grim garden with sage greens, apricot and lilac, dark chalk outlines. No living characters. Art direction: an original hand-drawn 2D cartoon illustration with the craft of a richly printed 1990s tabletop game. Bold hand-inked dark brown contours, delightfully crooked silhouettes, clear big shapes, energetic strong poses in inanimate architecture, opaque painted gouache flats with lightly stippled screenprint grain, occasional paprika red and chartreuse with deep petrol teal, plum purple, amber and warm cream. Punchy color separation, stage-set depth, playful spooky slapstick. Stylized, charismatic and whimsical. Full bleed, no frame, no text, no letters, no logo, no interface. Original set design and props.
```

</details>

<details>
<summary>Graves</summary>

```text
Use case: illustration-story. Asset: original square head-and-shoulders illustrated character portrait of Graves, the fictional sarcastic Edwardian butler at Mothwick Manor. Exaggerated beanpole neck and chin, a big dramatic angular nose, one eyebrow startled and one eye wearily skeptical, slightly mismatched eyes, a tight side smirk, large flared silver-gray sideburns and wavy cowlick, ludicrously formal white wing collar and oversized oxblood bow tie, navy tailcoat. He looks like this is the third murder he has had to clean up today. Centered close-up, face takes up central 70% of square, espresso-ink contours in original expressively caricatured 1990s printed tabletop game gouache, bright cream facial highlights, petrol-blue slate background. Some paper grain, big readable shapes, one figure only, no text, no labels, no frame.
```

</details>

<details>
<summary>Cast portrait sheet</summary>

```text
Use case: illustration-story. Asset type: original modular cast portraits for a wacky Edwardian mansion party board game. Output exactly SIXTEEN independent portraits in a strict perfectly even 4-column 4-row grid, a full-bleed SQUARE image with no gutters or frames. Every character belongs completely inside their own equal square, shoulders cropped by bottom edge, with portrait centered and face fully readable. Big exaggerated silhouettes and faces that read well at 64 px. Different head shapes (long, triangular, round, square, pear), profusions of hair, expressive brows, big visible eyes, crooked smiles, silly squints. Witty off-kilter cartoon stage character designs in an original chunky hand-drawn black ink and colored dry gouache style on lightly worn printed tabletop stock. A colorful theatrical comic cast that looks sincerely silly. Use inviting burnt gold, cherry plum, moss green, sturdy cream, warm rose, teal and violet, punchy color blocks and deep outlines, warm matte light, a few painted shadow shapes. Shape-driven flat illustration with bright color, subtle paper texture, slightly messy lining, funny expressive line of action even within a front-facing head and shoulders. Dark textured teal, berry, and evergreen fields alternate with occasional brighter moss and muted violet fields to make the cast easy to tell apart. Big characters nearly fill their square. Adult faces with varied ages and complexions and unique costume silhouette. Hard straight color boundaries between tiles at the exact quarters of the page. Keep all sixteen guises distinct. No text, no typography, no watermark, no props obscuring faces, no blood or violence, no realistic or painterly rendered faces, no imitation of recognizable commercial game art.
Top row left-to-right: 1) prematurely gray wiry gentleman, long anxious face, ludicrously tall crooked black top hat with wine ribbon and burgundy bow tie; 2) majestic warm-brown-skinned older duchess with face like a pear, knowing crooked grin, enormous plum wide-brim hat and oversized ivory feather and pearls; 3) comically square-jawed young male gamekeeper with one skeptical raised eyebrow, brown tweed deerstalker and forest green vest; 4) lanky dark-haired maid with blazing side-eye, pointed nose, bright white zig-zag frilled cap and cream collar on a black dress.
Second row: 5) big-eyed deep-brown-skinned woman spirit medium with goofy very surprised expression, rust-red turban and gold crescent brooch; 6) outraged red-faced prune-like military colonel in khaki pith cap with ludicrous airborne pale moustache and moss uniform; 7) doe-eyed young heiress with round face, dark bob, jade headband with springy jade feather and dusty pink dress; 8) beaming older deep-brown-skinned gardener with wide cheeks and toothy grin, battered orange straw hat and indigo overalls.
Third row: 9) stern older white admiral with pinched drooping face, huge navy bicorne edged in gold, magnificent forked white beard and sea blue coat; 10) stocky matron cook with fiercely squeezed eyes, a tall toadstool-shaped white toque, white apron and rust scarf; 11) very long-faced middle-aged South Asian vicar, tiny round glasses and anxiously pursed lips, black flat brimmed hat and narrow white clerical collar; 12) adventurous tan-skinned woman aviator with a cheeky bucktoothed grin, rust flying cap, gold goggles pulled up on forehead, leather jacket and cream windblown scarf.
Bottom row: 13) pale skinny silver-haired widow in crazy swooping black mourning fascinator, wicked deadpan, dramatic black veil positioned behind face; 14) round-faced East Asian woman painter with blue-green lopsided artist beret, paint on cheek, guileless smirk and deep blue scarf; 15) spherical grinning ruddy older oil baron with a gigantic ochre Western hat, a grand zig-zag mustache and wine jacket; 16) regal olive-skinned opera soprano with a wonderfully dramatic large O mouth and quizzical brows, gilded winged feather headpiece and cherry stage gown.
```

</details>

<details>
<summary>Role token sheet</summary>

```text
Use case: illustration-story. Asset: small illustrated secret-role tokens for an original cartoon Edwardian haunted-manor game. Strict square 3x3 contact sheet of nine individual equally sized square cells, hard edges between cells, no gutters, no grid borders, no type or letters, no characters. In each cell is one BIG unmistakable hand-inked cartoon cutout with shaded brass highlights, lit by amber, printed paper grain, and room all around it to read as an icon. Saturated dark monochrome backgrounds, contrast even as 34px thumbnails. No drawing crosses a grid boundary. Row 1 left to right: jaunty brass holder with a half-melted candle and a big gold flame against bottle green, a tilted magnifying glass with exaggerated cream glass gleam against muted blue violet, a plump old black and burgundy doctor's bag with a prominent plain ivory medical plus and brass latch against deep petrol blue. Row 2 left to right: bright blunt cartoon silver pie server with ruffled red ribbon against deep oxblood, a dramatically lopsided black silk top hat with wine ribbon and gold pin against eggplant, a round blank vermilion wax seal with an ornamental scallop on dark copper. Row 3 left to right: a golden bell on deep violet, a stylized stone owl on bottle green, an ornate golden key on coal. All in matching expressive 2D comic gouache and ink with strong graphic shapes, no realism, no text, no weapons, no gore.
```

</details>

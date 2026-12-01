# Composing for Shader Wall

Open a slot study on the wall and look for the turn, seam or change of scale that gives the print its subject. The study uses muted inks. Your finished print uses the eight wall colours. Start with one line you want a visitor to be able to follow, then decide where it splits, bends or disappears behind another surface.

| Measure on the finished 64 × 64 print | Starter | Standard | Showcase |
| --- | ---: | ---: | ---: |
| Points | 1 | 3 | 6 |
| Maximum expression nodes | 9 | 24 | 64 |
| Colours covering at least 41 pixels each | 4 | 5 | 6 |
| Maximum share of any one colour | 60% | 50% | 40% |
| Minimum changed pixels along each axis | 512 | 512 | 512 |
| Different 4 × 4 patch shapes | 12 | 96 | 192 |
| Blocks containing a colour junction | 8 | 24 | 40 |
| Quiet 2 × 2 patches | 256 | 384 | 512 |
| Minimum block-colour distance in pixel assignments | 164 | 205 | 246 |

## What the checker sees

**Patch shapes measure local variety.** Divide the image into 256 fixed tiles of 4 × 4 pixels. Within a tile, number the colours in order of first appearance, reading from left to right and top to bottom. Count the different resulting shapes. Repeating a square border in eight different inks still repeats the same shapes.

**Junctions measure where the colours meet.** Divide the frame into 64 blocks of 8 × 8 pixels. A block counts once if any 2 × 2 square fully inside it contains three or four different colours. A standard print spreads these meetings across at least 24 blocks. A showcase extends them to at least 40. This leaves room for a print to have a relatively calm edge.

**Quiet patches give the eye places to rest.** Slide a 2 × 2 window through all 63 × 63 positions, without wrapping the frame. A window counts if it contains one or two colours. A long ribbon can contribute many overlapping quiet windows, even when fine crossings elsewhere create hundreds of patch shapes.

**Distance measures a change in composition.** Count pixels of each of the eight colours in each 8 × 8 block. Compare two prints by adding up the absolute differences between corresponding counts, then halve the sum. A distance of 164 means that at least 164 pixels would have to change block or colour to reconcile the counts. Try all eight rotations and reflections and require the minimum in the table in *every* orientation. For a current peer, use the larger of the two slots’ minimums. Every accepted panel and the Crossing Waves format example are references. The original copy rule still catches an exact picture after any wrapped whole-pixel offset, rotation, reflection or one-to-one palette reassignment. A copy message names the reference. Change how the fields intersect or where the composition gathers, then check again.

## Three studies at the desk

| Tier | Passing composition | Rejected shortcut |
| --- | --- | --- |
| Starter | A single slanted fold cuts through Slanted Flutes. Its scallops give **46** patch shapes, **18** junction blocks and **3,805** quiet patches with nine nodes. [Panel](examples/starter-pass.json) | Even diagonal bands cover the palette, but make only **1** patch shape and **0** junction blocks. [Panel](examples/starter-reject.json) |
| Standard | In Copper Shoals, a folded bank cuts off a wave. The interrupted contours make **165** shapes and **54** junction blocks, leaving **2,559** quiet patches. [Panel](examples/standard-pass.json) | Nested square frames turn at four corners but repeat only **1** patch shape. The slot needs **96**. [Panel](examples/standard-reject.json) |
| Showcase | Estuary Atlas blends fields across a meander. Broad ribbons and compact islands produce **254** shapes, **64** junction blocks and **2,410** quiet patches. [Panel](examples/showcase-pass.json) | Concentric rings create **153** shapes, short of **192**, and have **0** of the required **40** junction blocks. [Panel](examples/showcase-reject.json) |

## Check your panel

Use the item’s exact ID and path. For example, a contributor working on v007 would run the following from the project root.

```sh
node tools/desk-check/local.mjs panels/v007.json
```

To check a teaching study without writing into an open slot, run the project judge directly.

```sh
node tools/desk-check/panel.mjs --id v007 docs/examples/starter-pass.json
```

A successful final line starts with `ACCEPTED:`. Your local comparison includes the panels in your checkout. CI reads the item limits, archive and historical records from the trusted base branch. The six pre-floor panels are identified by ID and SHA-256 in [the legacy register](../desk/legacy.json). Only a matching historical file receives its original admission on catalogue readback. Its picture continues to count in comparisons. A new addition to a reopened slot must pass all current rules.

## Work limits

The input budget is 4,096 bytes and 16 expression levels. The interpreter evaluates at most the slot’s node cap per pixel, for 4,096 pixels. Patch counting reads 256 tiles of 16 samples. The craft measures share one scan of 3,969 windows of four samples. Each coarse comparison visits at most 8 orientations × 64 blocks × 8 colours. There are at most 33 slot references plus the format illustration. The exact-image test first checks the eight colour totals. For matching totals it uses colour links on the fixed 64 × 64 torus and at most 64 candidate horizontal offsets per orientation. The complete arithmetic, text and axis rules are in the [panel format](FORMAT.md).

**Your name beside a Shader Wall panel**  
The gallery shows your public handle beside the accepted panel when visitors open the picture it draws. The credit stays with that panel and appears on your contributor page.

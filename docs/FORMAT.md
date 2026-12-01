# Panel format

Add one UTF-8 JSON file at the work item's slot path, for example
`panels/v004.json`. The gallery has slots `v001` through `v033`. The first
three already hold seed panels. The contribution is the JSON file alone.

## Example

Crossing Waves illustrates the file syntax. For a passing composition at each tier, read the [quality guide](QUALITY.md).

```json
{
  "id": "v004",
  "title": "Crossing Waves",
  "description": "Mint and coral arcs weave through indigo bands at an angle.",
  "expression": ["add", ["sin", ["mul", 144, "x"]], ["sin", ["mul", 379, "y"]]]
}
```

## File and fields

The file is at most 4,096 bytes. Use strict JSON with unique object keys, no
byte order mark, and no NUL. Object keys `constructor`, `prototype` and
`__proto__` are forbidden. All four fields below are required. Extra fields
are rejected.

| Field | Rule |
| --- | --- |
| `id` | Slot ID, equal to the filename stem. |
| `title` | 1–60 Unicode characters. Start with a letter or number. |
| `description` | 1–160 Unicode characters. Start with a letter or number. Describe the composition, colours and texture for someone who cannot see it. |
| `expression` | A single arithmetic expression tree as defined below. |

Text fields may use letters, combining marks, numbers, ordinary spaces and
`. , ' ’ ! ? ( ) -`. Skip outer spaces, line breaks, emoji, control and
invisible formatting characters, markup and links. The checker also rejects
domain-like text such as `www.`, adjoining labels with a suffix of two or more letters (including internationalized names), and dotted IPv4-style numbers. Decimal measurements, initials such as `e.g.`, and ordinary sentence-ending periods are allowed. Every contribution has one
title and one description. Author credit comes from the gallery index.

## Expression tree

A leaf is `"x"`, `"y"`, or a JSON integer from −8192 through 8192. Write whole
numbers without a decimal point or exponent. An operation is an array whose
first entry is one of the names below, followed by exactly its operands in
order. Each leaf and operation costs one node. The root is level 1 and there
are at most 16 levels, including leaves. Check your item's `max_nodes`.
Operations are side-effect-free and take no external inputs.

The signed fixed-point unit is 256. At column `c`, row `r` (both 0–63),
`x = 8c − 252` and `y = 8r − 252`. The top left is `(−252, −252)`.
After each operation, values outside −8192 through 8192 clamp to that range.
All arithmetic at evaluation time is whole-number arithmetic. Truncation
rounds toward zero, including for negative results.

| Array | Value before clamping |
| --- | --- |
| `["add", a, b]` | `a + b` |
| `["mul", a, b]` | `trunc(a × b / 256)` |
| `["sin", a]` | One turn per 256 units. Take the nonnegative remainder modulo 256, divide by 4 and round down to get an index 0–63 into the literal sine table in [src/paint.js](../src/paint.js). The table contains the nearest integers to `256 × sin(2πi/64)`. |
| `["abs", a]` | Absolute value of `a`. |
| `["min", a, b]` | Smaller value. |
| `["max", a, b]` | Larger value. |
| `["mix", a, b, t]` | Clamp `t` to 0–256 and take `trunc((a × (256 − t) + b × t) / 256)`. |
| `["mod", a, b]` | Nonnegative remainder of `a` modulo `b`. The second operand must be a literal integer from 1 to 8192, and counts as a node. |

The final result wraps modulo 256. Divide the nonnegative remainder by 32
and round down to get a palette index. The palette, in order from 0 to 7, is
midnight `#101426`, indigo `#273265`, slate blue `#3f6696`, sea glass
`#6eaaad`, pale mint `#dce6c7`, honey `#f1bf75`, coral `#e87864`, and
plum `#793f69`. The browser enlarges the same 64 × 64 pixels, so all
accepted artwork has a visible pixel texture.

## Acceptance rules

1. **Use the slot from your item.** The gate accepts one newly added regular
   file at the slot path. Title the pull request with its item ID. Item
   limits and the comparison archive in CI come from the base checkout.
2. **Use a legal, bounded tree.** Meet the node, nesting and byte limits above.
   Exceeding a work budget is a rejection. There are 4,096 pixels and at most
   64 node evaluations per pixel. The archive comparison is bounded by the 33
   slot names and the finite transforms below.
3. **Spread the colours.** At least the item's `min_colours` palette colours must
   individually cover at least 1% of the raster (41 pixels). The most common
   colour must cover at most the item's `max_colour_percent`, never above
   60%. Percentages are compared by integer cross-multiplication. Palette
   presence alone does not make a speck of colour count.
4. **Use both axes visibly.** For each row, count the pixels that would need
   to change to make that row a single colour. Use the row's most common
   colour to calculate this minimum. Sum over all rows. At least 512 pixels
   must need to change. Repeat independently with columns, also requiring at
   least 512 pixels. A nominal reference to `x` or `y` and a tiny exception to
   a flat stripe pattern will fail.
5. **Draw a new print.** Title, description and expression spelling do not
   enter the comparison. For each existing panel, the check considers all
   eight square rotations and reflections. It rejects an exact pixel
   match at any wrapped whole-pixel horizontal and vertical offset after any
   of those transforms, allowing any one-to-one global reassignment of palette colours. For
   example, adding 32 to the root merely moves every pixel one entry along
   the palette and is still a copy. Independently, the check fingerprints each image as
   64 square blocks of 8 × 8 pixels, each storing its eight colour counts.
   At each rotation/reflection with the block grids aligned, add up the
   colour-count discrepancies across all blocks and divide by two. The
   checker rejects at most 122 discrepant assignments (3% rounded down).
   This is a coarse similarity rule. An approximate recolouring,
   a nonwrapped crop, a subpixel shift, or a larger edit can exceed the rule
   even when the art is recognisable. The block comparison uses the original palette identities.

6. **Meet the composition floor.** Your item gives the minimum variety of small shapes, the number of regions with colour junctions, the amount of breathing room and the distance from other work. The [quality guide](QUALITY.md) defines the measures and gives passing and rejected examples at each tier.

A malformed base panel or unavailable base folder fails the check. The desk
can remove an existing panel through its separate removal workflow path.

## Try it locally

From the project root with Node 22 or newer:

```sh
node tools/desk-check/local.mjs panels/v004.json
```

The last line starts with `ACCEPTED:` or `REJECTED:`. An acceptance reports the
node count, number of qualifying colours, largest colour's pixel count, and
minimum changed pixels in x and y. The local check omits the file you are
checking from the archive. The pull request gate separately checks the
base slot, the changed path list, the file mode and the pull request title.

## Make a good one

Start with a fold (`abs`) or a wave (`sin`). Add a second direction, then
change one frequency or use `mix` to give the canvas a focal point. Use
`npm run registry -- --no-history` and `npm run serve` to preview the wall.
Try a few compositions and inspect the panel at full display size before
describing it. Keep search and preview scripts on your machine.

# Mark options

Candidates for the Wisp mark, waiting for the owner's pick. Periwinkle `#8d9aff` on black.

| Option | Idea                                               |
| ------ | -------------------------------------------------- |
| A      | One freehand stroke that loops once and thins away |
| B      | A dot with a fading trail, for tiny sizes          |
| C      | A smoke curl                                       |
| D      | A lowercase w written in one stroke                |
| E      | Two rising strands, the second fainter             |

`*.svg` is the app-icon tile, `*-mark.svg` the mark alone. `sheet.html` shows each one at 128, 64, 32 and 16px and next to the wordmark.

Regenerate after editing a curve:

```sh
node brand/options/generate.mjs
```

Once a mark is picked, this folder is replaced by `brand/src` and an export script for every asset in plan section 3 ("Identity").

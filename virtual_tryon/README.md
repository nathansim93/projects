# FitRoom: virtual try-on

A browser app for trying clothes on a body built from your own measurements. It shows how each size fits and which colors suit you, before you buy anything.

Open `index.html` in a browser. There is no build step and nothing to install.

## What it does

- **Body profile:** enter height, chest/bust, waist, hips and inseam in inches or centimeters, or start from a body-shape preset. The mannequin is drawn to your proportions, including its height against a ruler.
- **Try-on:** pick garments from the rack and layer a top, a bottom (or a dress) and a jacket. Each garment is drawn from its real finished measurements, so a size that's too small shows pull lines and one that's too big hangs loose.
- **Size advice:** every item shows your best size. The fit check compares the garment to your body at the chest, waist, hips, length, sleeves and inseam, and labels each one (too tight, snug, just right, roomy, too loose).
- **Color match:** pick a skin tone and undertone. Each garment color gets a score with reasons, and you get a palette of colors that flatter you ("Autumn", "Winter" and so on), which you can tap to apply.
- **Saved looks:** outfits, your profile and looks are saved in the browser's localStorage.

## How fit is calculated

- `js/data.js` holds typical US women's and men's size charts plus each garment's *designed ease*: how much bigger than the body it is meant to be (a slim tee about 1.5″ at the chest, a relaxed sweater about 9″).
- `js/fit.js` computes the garment's measurements for each size, subtracts yours, and compares the result with the designed ease. Lengths are compared with where that style should end on your body (for example, the top of the hip for a tee, or mid-calf for a midi dress).
- `js/color.js` scores colors on hue temperature against your undertone, on contrast with your skin, and on whether the color is close enough to your skin to wash you out.
- `js/render.js` draws the mannequin and garments as SVG from the same measurements.

## Tests

```bash
node --test tests/*.test.js
```

## Ideas for next steps

- Photo try-on: detect body landmarks in a user's photo with a pose model such as MediaPipe Pose, then warp garment images onto it, or call a diffusion try-on model (IDM-VTON-style) through an API.
- Real product data: import retailers' size charts per brand, since sizing varies a lot between brands.
- Fit feedback: let users record "bought M, it was tight" to adjust future recommendations.
- Side and back views, and more garment types.

# FitRoom: virtual try-on

A browser app for trying clothes on a body built from your own measurements. It shows how each size fits and which colors suit you, before you buy anything.

There are two parts:

- **Photo try-on** (`photo.html`): upload a photo of yourself, add clothes by pasting product links, and get a realistic generated image of you wearing them. Needs the server below.
- **Fit and color** (`index.html`): a mannequin built from your measurements, with size and color advice. Works by opening the file directly.

## Running it

```bash
GEMINI_API_KEY=your-key node server.js
```

Then open http://localhost:3000. The server has no dependencies and needs Node 20 or newer. Get a key from Google AI Studio (aistudio.google.com/apikey). Image generation is not included in Google's free plan: billing must be turned on for the key's project, and each image is then charged.

Other settings: `PORT` (default 3000), `TRYON_MODEL` (default `gemini-3.1-flash-image`; the older `gemini-2.5-flash-image` is cheaper but often returned the photo unchanged in testing), `DESCRIBE_MODEL` (default `gemini-flash-latest`), and `TRYON_MOCK=1` to run without a key (the "result" is your own photo, for working on the interface).

## Size advice on the photo page

Enter height and weight (and tape measurements if you have them). For each selected garment the page shows:

- **A size from a typical US chart**, worked out in the browser (`js/sizing.js`). Chest, waist and hips are estimated from height and weight with rough population averages unless tape measurements are given.
- **A size from the shop's own size guide**: upload a screenshot of the size chart from the product page. A vision model reads the chart, compares it with your measurements, and returns the size, an alternative, and the numbers it used so you can check them.

Shops such as Uniqlo and H&M block automated visits, so the size guide cannot be fetched from the link; the screenshot is the way in.

## Putting it online

The app is a single Node web service with no dependencies, so any Node host works. On Render (render.com): create a Web Service from this repository, choose the branch that holds the app, set Root Directory to `virtual_tryon`, Build Command to `npm install` and Start Command to `npm start`, and add these environment variables:

- `GEMINI_API_KEY`: your Gemini key.
- `APP_PASSWORD`: a passcode visitors must enter. Always set this on a public host; without it anyone with the link can spend your API credit.
- `TRYON_DAILY_LIMIT` (optional): the most try-on images generated per day across all visitors. Default 100.

## How photo try-on works

1. The browser shrinks your photo to at most 1536 px and keeps it in the page; nothing is saved on the server.
2. When you paste a product link, the server fetches the page and reads the product photos from its Open Graph and JSON-LD tags. A direct link to a photo also works. Uniqlo links are handled without visiting the page: the photo addresses are built from the product number in the link. Some shops, H&M among them, block automated visits; in that case paste the photo's own address (right-click the product photo and copy its address) or upload the photo.
3. When a garment is added, a fast vision model works out which item in the photo is for sale (shop photos often show a whole outfit) and describes it, for example "bottom: black wide-leg pleated trousers". For Uniqlo it compares the color variants: the product is the item whose color changes. The type is shown on the garment and can be corrected.
4. "Try it on" sends your photo and up to three garment photos to Google's Gemini image model with instructions to keep your face, body and background unchanged and reproduce the garment faithfully.

The server only fetches public `https` addresses and refuses private network addresses, since it fetches whatever link a visitor pastes.

The generated image is an approximation: color, pattern and drape are usually close, but it cannot tell you whether a specific size fits. Use the Fit and color page for sizing.

## What Fit and color does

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

- Combine the two parts: use the measurements and size advice to tell the image model how loose or tight the chosen size should look.
- Host it so other people can use it, with sign-in and a per-user limit, since each try-on costs money.
- Real product data: import retailers' size charts per brand, since sizing varies a lot between brands.
- Fit feedback: let users record "bought M, it was tight" to adjust future recommendations.
- Side and back views, and more garment types.

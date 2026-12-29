# Dream catcher

A 3D dream catcher hanging in a moonlit pine forest. You write down a dream, pick how it felt, and release it. It drifts through the night as a bead of light and gets caught in the web, which lights up where it lands. Tap any glowing bead to read its dream again.

Live site (once GitHub Pages is on): https://surathdurgaprasad.github.io/dream-catcher/

## What is in the scene

- A hoop wrapped in a spiral strip of leather, with a hanging loop and cord.
- A sinew web knotted the traditional way: each round of hitches is tied onto the middle of the threads before it, which bends them into the diamond pattern and leaves a small hole in the centre.
- Glass and stone beads woven into the web, and five strands of beads with hawk, owl and raven feathers that sway in the wind and swing when a dream lands.
- A night sky with twinkling stars, a faint band of the galaxy, the moon, two rows of pines with low moonlit mist between them, and drifting motes that blur when they are near the camera (a few warm ones glow and fade like fireflies).
- Soft bloom on everything that glows.

Everything is drawn in code (`js/catcher.js`, `js/textures.js`, `js/sky.js`), so there are no model or image files.

## Using it

- **Write a dream** in the box at the bottom, pick a mood (Joyful, Calm, Strange, Flying, Lost, Nightmare) and press **Release dream**. Ctrl+Enter or Cmd+Enter also releases it.
- **Look around**: drag to turn, scroll or pinch to zoom, right-drag to pan. With nothing focused, the arrow keys turn the view and + / - zoom. **Full view** brings the camera back.
- **Read a dream**: tap or click a glowing bead. Hovering shows the first words. **Previous dream** and **Next dream** on the card step through the others.
- **Dreams** opens the list of caught dreams, with a filter by mood. Choosing one flies the camera to its bead.
- **Let it go** on one of your own dreams removes it.
- **Sound** plays a quiet night chord with wind in the pines, and a chime when a dream is caught. It is made with Web Audio, so there are no sound files.
- Escape closes the open panel. Reduced motion settings are respected, also when changed while the page is open.
- If the browser has no WebGL, the page says so and still lists the dreams kept in this browser.

## Where dreams are kept

GitHub Pages only serves static files, so each visitor's dreams are saved in their own browser (`localStorage`, key `dream-catcher.v1`). Nothing is uploaded and visitors cannot see each other's dreams. Clearing browser data removes them.

Sixteen made-up sample dreams are shown so the web is not empty on a first visit. They can be hidden from the Dreams panel.

### Option: a shared wall of everyone's dreams

To let visitors see each other's dreams you would need a small backend. This is not set up. Two reasonable ways:

1. **Supabase**: a `dreams` table (`id`, `text`, `mood`, `created_at`, `approved`), row level security that lets anyone insert but only reads `approved = true` rows, and the Supabase JS client loaded from a CDN. Free tier is enough to start.
2. **Cloudflare Worker + D1**: a Worker with `POST /dreams` and `GET /dreams`, rate limited per IP, and the static site still on Pages.

Either way, a public wall needs moderation before dreams show (people will post personal details, spam and abuse), a length limit, a report button, and a privacy note that says dreams become public.

## Run it on your computer

It is a static site with no build step. Browsers block ES modules on `file://`, so serve the folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Put it on GitHub Pages

1. Push these files to the `main` branch of the `dream-catcher` repository (the repository must be public for free Pages).
2. In the repository, open **Settings > Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick **main** and **/ (root)**, and press **Save**.
4. After a minute or two the site is live at `https://surathdurgaprasad.github.io/dream-catcher/`.

The `.nojekyll` file stops GitHub from running Jekyll over the files.

## Files

| Path | What it does |
| --- | --- |
| `index.html` | Page layout, panels and the import map for Three.js |
| `style.css` | All styling |
| `js/main.js` | Renderer, camera, bloom, dream beads, release flight, picking and the UI |
| `js/catcher.js` | Hoop, web, beads, strands and feathers, plus the sway and wind physics |
| `js/sky.js` | Sky, stars, moon, treeline and motes |
| `js/textures.js` | Leather, feather, moon, glow and treeline textures drawn on canvas |
| `js/dreams.js` | Moods, sample dreams and browser storage |
| `js/audio.js` | Night ambience and chime |
| `vendor/three/` | Three.js r171 (MIT licence), so the site works without a CDN |

## A note on the tradition

Dream catchers come from Ojibwe (Anishinaabe) tradition. This site is an art piece inspired by the idea, not a traditional object.

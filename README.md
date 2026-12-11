# Portfolio

Source for [yuvaprakashsai.web.app](https://yuvaprakashsai.web.app/), a static site with no build step.

- `public/index.html`: all page content
- `public/style.css`: styles, light and dark
- `public/app.js`: the animations, the career trace, the skill search and the Ctrl K menu
- `public/resume.pdf`: the resume linked from the page

## Preview locally

```
python -m http.server 5520 --directory public
```

Then open http://localhost:5520.

## Deploy

```
npm install -g firebase-tools
firebase login
firebase deploy --only hosting
```

This deploys two Firebase Hosting sites in the `yuvaprakashsai-portfolio` project (see `firebase.json` and `.firebaserc`):

- `main` → https://yuvaprakashsai.web.app, the portfolio itself
- `legacy` → https://yuvaprakashsai-portfolio.web.app, the old address, which permanently redirects every path to the same path on the new address

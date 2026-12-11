# Portfolio

Source for [yuvaprakashsai-portfolio.web.app](https://yuvaprakashsai-portfolio.web.app/), a static site with no build step.

- `public/index.html`: all page content
- `public/style.css`: styles, light and dark
- `public/app.js`: draws the career timeline from the dates in its `roles` list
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

# Vaasan Lounaat

Lounasmenujen kokoaja Vaasan keskustan ravintoloille. Hakee päivän menut ja näyttää ne kortteina.

## Tekniikka

- Yksi `index.html` — kaikki CSS ja JS sisällä
- **Palvelinpuoli**: `netlify/functions/fetch-menus.js` hakee menut Node.js:llä (ei CORS-rajoituksia)
- **Selainpuoli (fallback)**: Jos Netlify Function ei vastaa, käytetään CORS-proxyja (allorigins, codetabs)
- **Cache**: Netlify Blobs (store: `lunch-menus`, avain: `menus-YYYY-MM-DD`)
- **Scheduled**: Klo 07:00 UTC (ma–pe) funktio hakee päivän menut automaattisesti Blobsiin
- Jokaisella ravintolalla oma parseri (Raflaamo API, Lounastauko API, HTML-scraping, kovakoodatut)

## Rakenne

```
index.html                          # Frontend (CSS + JS)
netlify.toml                        # Netlify-konfiguraatio
netlify/functions/
  fetch-menus.js                    # Netlify Function (GET + scheduled)
  package.json                      # Node-riippuvuudet funktioille
```

## GitHub & Netlify

- GitHub-repo: https://github.com/tapiovesiluoma-cyber/vaasa-lounaat
- Netlify-deploy: automaattinen GitHubista (kun linkitetty)
- Netlify CLI: `netlify deploy --prod` manuaaliseen deployaukseen

## Julkaisu

Netlify hoitaa deployauksen automaattisesti kun GitHub-repo on linkitetty.
Manuaalinen deploy: `netlify deploy --prod` projektin juuressa.

## Huomioita

- Ravintoloiden sivut ja API:t muuttuvat — parserit voivat mennä rikki
- Uusia ravintoloita lisätään: lisää `netlify/functions/fetch-menus.js`:ään parseri + fetcher + RESTAURANTS-listaan
- Päivämäärävalitsin ja "tänään"-nappi navigointiin
- HEJM-ravintolan PDF-parsinta on toistaiseksi fallback (näyttää linkin ravintolan sivulle)

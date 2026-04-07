# Vaasan Lounaat

Lounasmenujen kokoaja Vaasan keskustan ravintoloille. Hakee päivän menut ja näyttää ne kortteina.

## Tekniikka

- Yksi `index.html` — kaikki CSS ja JS sisällä
- Ravintoloiden menut haetaan CORS-proxyjen kautta (allorigins, codetabs)
- Jokaisella ravintolalla oma parseri (Raflaamo API, Lounastauko API, HTML-scraping, kovakoodatut)
- Tiedot eivät tallennu — haetaan aina tuoreena

## Julkaisu

SFTP domainkeskukseen (ohjeet globaalissa CLAUDE.md:ssä).

## Huomioita

- Ravintoloiden sivut ja API:t muuttuvat — parserit voivat mennä rikki
- Uusia ravintoloita lisätään kopioimalla olemassa olevan parserin rakenne
- Päivämäärävalitsin ja "tänään"-nappi navigointiin

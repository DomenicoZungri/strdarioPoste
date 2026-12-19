# TrovaZona

Web app statica per trovare istantaneamente la **zona postale** di riferimento partendo dal nome di una via, dal comune, dal CAP o direttamente dal codice zona (area di Padova e comuni limitrofi).

## Funzionalità

- **Ricerca istantanea e intelligente**: ignora maiuscole, accenti e apostrofi (es. `via monta` → `Via Monta'`), funziona in qualsiasi ordine (`cadoneghe bragni`) e tollera piccoli errori di battitura.
- **Raggruppamento multi-zona**: le vie divise su più zone nello stesso comune (es. `Via Bragni`, Cadoneghe) compaiono in un'unica scheda con tutti i badge zona (**26A**, **26B**), la barra proporzionale e il dettaglio civici.
- **Filtri rapidi per comune**: utili per vie presenti in più comuni (es. `Via Roma`).
- **Vista "Sfoglia zone"**: esplora tutte le 103 zone filtrabili per comune e consulta l'elenco completo delle vie (ordinabile A–Z o per numero di civici).
- **Copia rapida** cliccando su un badge zona o sul pulsante `Copia`.
- **Tema chiaro / scuro** salvato automaticamente nel browser.
- **Ricerche recenti** e scorciatoie da tastiera (`/` o `⌘K` / `Ctrl+K`).
- **Nessun server richiesto**: funziona anche aprendo direttamente `index.html`.

## Riepilogo dati

| Metrica | Valore |
| --- | --- |
| Civici totali validati | **52.802** |
| Record (zona/comune/CAP/via) | **2.337** |
| Vie uniche (via + comune) | **2.233** |
| Zone | **103** |
| Comuni | **11** |

## Struttura della repository

```text
cerca-zona-strade/
├── index.html      # Interfaccia web
├── styles.css      # Stili, design responsive e tema chiaro/scuro
├── app.js          # Motore di ricerca, raggruppamento e UI
├── data.js         # Dataset JSON/JS pronto per il browser
├── raw_data.csv    # File CSV sorgente
└── build_data.py   # Script Python per rigenerare e validare data.js
```

## Come aggiornare i dati

1. Sostituisci `raw_data.csv` con la nuova esportazione CSV.
2. Esegui:
   ```bash
   python3 build_data.py
   ```
   Lo script verifica automaticamente tutti i subtotali (zona, comune, CAP) e il totale complessivo prima di rigenerare `data.js`.

## Pubblicazione

È un sito completamente statico: puoi pubblicarlo direttamente su **GitHub Pages**, **Netlify** o **Vercel** senza alcuna configurazione di build.

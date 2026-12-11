# Moje poznámky

Moje vlastní online poznámky. Píšu je na počítači nebo na mobilu a na ostatních
zařízeních se objeví za pár vteřin. Všechno se ukládá na můj Google Drive do složky
**Poznámky (web)**, takže to vidím i v aplikaci Google Drive.

Adresa: **https://vm0109.github.io/Poznamky-APP/**

## Co to umí

- **Domů** – hlavní stránka, která se ukáže, když jsem na stránce nebyl víc než hodinu
  (jinak se otevře tam, kde jsem skončil):
  - uvítání s datem, počasím pro Prahu a varováním (sníh, sněhová bouře, vítr, mráz, náledí),
    zajímavostí dne a odkazy na zprávy (ČT24, iROZHLAS, ČHMÚ, Wikipedie)
  - „Máte X nových nepřečtených mailů, důležité jsou Y“ – počítá se jen z posledních 50 mailů v doručené poště
  - úkoly s fajfkou, termínem (prošlý svítí červeně, dnešní oranžově) a barevným štítkem, který si pojmenuješ
    (klik na kolečko u úkolu); filtry Vše / Dnes / Tento týden / Hotové a ukazatel, kolik je hotovo;
    ukládají se do `Úkoly.json` na Drivu
  - kalendář po měsících s tečkami u dnů s akcí + přidávání akcí rovnou do Google Kalendáře
    (objeví se i v mobilu) a seznam nadcházejících akcí
  - **Trhy** – živé ceny BTC, ETH, SOL (CoinGecko, jen se zobrazí); po kliknutí graf za 3 měsíce; odkazy na akcie a krypto
  - **Dění ve světě** – novinka z rubriky „In the news“ na Wikipedii, každou hodinu jiná; odkazy na ČT24, iROZHLAS, ČHMÚ, Reuters, Wikipedii
  - velké hodiny
- tmavý fialový vzhled ve stylu moderního dashboardu; hlavní barvu změníš v `styles.css` hned nahoře (`--accent`)
- poznámky (obyčejný text) rozdělené do složek
- nahrávání souborů do 50 MB (PDF, Word, Excel, PowerPoint, obrázky…), i přetažením myší
- synchronizace mezi zařízeními každé 3 vteřiny
- když stejnou poznámku upravím na dvou místech najednou, nic se nepřepíše: stránka se zeptá,
  kterou verzi nechat, a tu druhou uloží jako kopii
- když vyprší přihlášení nebo vypadne internet, rozepsaný text zůstane uložený v zařízení
- složka **Výplatní pásky** + tlačítko na aplikaci Výplatní lístek (iPhone)
- tlačítko na **PairDrop** (posílání souborů po wifi mezi zařízeními)
- dá se „přidat na plochu“ jako aplikace (Windows, iPhone, Android)

Oprávnění, o která stránka žádá:
- `drive.file` – vidí jen soubory, které sama vytvořila nebo nahrála, zbytek Drivu ne
- `calendar.events` – čte a přidává akce v kalendáři
- `gmail.metadata` – obsah mailů číst **nemůže**; stránka si stahuje jen ID posledních 50 zpráv, aby spočítala nepřečtené

Kalendář a Gmail jde při přihlášení odškrtnout, stránka pak jen ukáže, že je nemá povolené.
Počasí jde z Open-Meteo (zdarma, bez účtu) a jen se zobrazí, nic se neukládá.

## Jednorázové nastavení

### 1. Google Cloud (zdarma, bez platební karty)

Projekt `poznamkyapp-517212` už je založený, Drive API a Calendar API zapnuté a Client ID
je v souboru `js/config.js`. Zbývá:

0. Zapnout **Gmail API**: https://console.cloud.google.com/apis/library/gmail.googleapis.com → Enable

1. Otevřít https://console.cloud.google.com/auth/clients a kliknout na klienta **Poznamky web**.
2. Do **Authorized redirect URIs** přidat přesně tyhle dvě adresy (i s lomítkem na konci) a uložit:
   - `https://vm0109.github.io/Poznamky-APP/`
   - `http://localhost:3000/`
3. Na https://console.cloud.google.com/auth/audience musí být můj Gmail v **Test users**
   a režim **Testing**.

Při prvním přihlášení Google napíše „Google tuto aplikaci neověřil“. Je to moje aplikace,
takže kliknu na **Pokračovat** a povolím Drive i Kalendář.

> Client secret se v prohlížeči nepoužívá a do repozitáře nepatří (je v `.gitignore`).

### 2. GitHub Pages

1. Repozitář musí být **veřejný** (s bezplatným GitHubem fungují Pages jen u veřejných
   repozitářů). V kódu nejsou žádná hesla ani data, ty jsou jen na mém Drivu.
2. https://github.com/VM0109/Poznamky-APP/settings/pages → Source: **Deploy from a branch**,
   Branch: **main**, složka **/ (root)** → Save.
3. Za 1–2 minuty běží stránka na https://vm0109.github.io/Poznamky-APP/

## Přidání na plochu

- **iPhone (Safari):** Sdílet → Přidat na plochu
- **Android (Chrome):** menu ⋮ → Přidat na plochu / Instalovat aplikaci
- **Windows (Edge nebo Chrome):** ikona instalace v adresním řádku, nebo menu → Aplikace → Nainstalovat

## Jak je to udělané

Čisté HTML, CSS a JavaScript, nic se nebuilduje. Stránka mluví přímo s Google API.

| Soubor | Co dělá |
|---|---|
| `index.html`, `styles.css` | vzhled stránky |
| `js/app.js` | propojuje všechno dohromady (seznamy, editor, ukládání) |
| `js/auth.js` | přihlášení Googlem (přesměrováním, funguje i v aplikaci na ploše iPhonu) |
| `js/api.js` | volání Google API, opakování při výpadku sítě |
| `js/drive.js` | práce se soubory a složkami na Drivu |
| `js/sync.js` | rozhoduje, co dělat se změnou z jiného zařízení; kontrola každé 3 s |
| `js/drafts.js` | rozepsaný text uložený v zařízení |
| `js/calendar.js` | akce z kalendáře, měsíční mřížka, přidávání akcí |
| `js/home-ui.js` | hlavní stránka Domů |
| `js/todos.js` | úkoly a spojování změn ze dvou zařízení |
| `js/weather.js` | počasí a varování pro Prahu |
| `js/welcome.js` | pozdrav, datum, zajímavosti, odkazy |
| `js/gmail.js` | počet nepřečtených mailů |
| `js/markets.js` | ceny kryptoměn a odkazy na trhy |
| `js/util.js` | drobné pomocné funkce |
| `js/config.js` | nastavení (Client ID, limity, odkazy) |
| `sw.js`, `manifest.webmanifest` | aby šla stránka přidat na plochu |

## Testy

```bash
npm test                      # testy logiky (Node 20+)
python3 -m http.server 3000   # spustí stránku na http://localhost:3000/
python3 tests/e2e/run.py http://localhost:3000/ /tmp   # test v prohlížeči s falešným Google Drivem (Playwright)
```

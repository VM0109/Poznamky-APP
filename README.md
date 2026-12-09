# Moje poznámky

Moje vlastní online poznámky. Píšu je na počítači nebo na mobilu a na ostatních
zařízeních se objeví za pár vteřin. Všechno se ukládá na můj Google Drive do složky
**Poznámky (web)**, takže to vidím i v aplikaci Google Drive.

Adresa: **https://vm0109.github.io/Poznamky-APP/**

## Co to umí

- poznámky (obyčejný text) rozdělené do složek
- nahrávání souborů do 50 MB (PDF, Word, Excel, PowerPoint, obrázky…), i přetažením myší
- synchronizace mezi zařízeními každé 3 vteřiny
- když stejnou poznámku upravím na dvou místech najednou, nic se nepřepíše: stránka se zeptá,
  kterou verzi nechat, a tu druhou uloží jako kopii
- když vyprší přihlášení nebo vypadne internet, rozepsaný text zůstane uložený v zařízení
- složka **Výplatní pásky** + tlačítko na aplikaci Výplatní lístek (iPhone)
- nadcházející akce z Google Kalendáře (14 dní dopředu)
- tlačítko na **PairDrop** (posílání souborů po wifi mezi zařízeními)
- dá se „přidat na plochu“ jako aplikace (Windows, iPhone, Android)
- světlý i tmavý režim podle systému

Stránka vidí jen soubory, které sama vytvořila nebo nahrála (oprávnění `drive.file`).
Zbytek mého Drivu nevidí. Kalendář jen čte.

## Jednorázové nastavení

### 1. Google Cloud (zdarma, bez platební karty)

Projekt `poznamkyapp-517212` už je založený, Drive API a Calendar API zapnuté a Client ID
je v souboru `js/config.js`. Zbývá:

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
| `js/calendar.js` | akce z kalendáře |
| `js/util.js` | drobné pomocné funkce |
| `js/config.js` | nastavení (Client ID, limity, odkazy) |
| `sw.js`, `manifest.webmanifest` | aby šla stránka přidat na plochu |

## Testy

```bash
npm test                      # testy logiky (Node 20+)
python3 -m http.server 3000   # spustí stránku na http://localhost:3000/
python3 tests/e2e/run.py http://localhost:3000/ /tmp   # test v prohlížeči s falešným Google Drivem (Playwright)
```

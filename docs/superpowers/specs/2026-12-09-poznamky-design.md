# Návrh: Moje online poznámky

Datum: 9. 12. 2026
Varianta: A (všechno na Google Drive)

## K čemu to je

Chci mít jedno místo, kde mám poznámky a menší soubory a vidím je na všech zařízeních
(Windows, iPhone, případně Android). Když něco napíšu na jednom zařízení, má se to na
ostatních ukázat nejpozději za pár vteřin. K tomu chci mít na stránce:
- výplatní pásky (nahrávám ručně + odkaz na aplikaci Výplatní lístek),
- nadcházející akce z Google Kalendáře,
- rychlý přístup k PairDropu na posílání souborů po wifi.

Poznámky jsou jen pro mě, nikdo jiný je nesmí vidět.

## Cíle

- Psaní obyčejných textových poznámek, rozdělených do složek.
- Nahrávání souborů do 50 MB (PDF, Word, Excel, PowerPoint, obrázky).
- Změny se mezi zařízeními projeví do cca 3 vteřin.
- Funguje v prohlížeči i jako „aplikace na ploše“ na Windows, iOS a Androidu.
- Přihlášení Google účtem, data na mém Google Drivu.

## Co to NEdělá (zatím)

- Žádné formátování textu (tučné, nadpisy, Markdown).
- Žádné sdílení s dalšími lidmi.
- Žádná práce bez internetu.
- Žádné automatické stahování výplatních pásek ze systému zaměstnavatele.
- Žádný vlastní server, žádné Raspberry Pi.

## Čemu se musí vyhnout

- Aby se k poznámkám nebo páskám dostal někdo bez přihlášení.
- Aby se při synchronizaci ztratil text, který jsem zrovna psal.

## Zvážené varianty

| Varianta | Jak | Plus | Mínus |
|---|---|---|---|
| **A – vše na Google Drive (vybráno)** | GitHub Pages + Google přihlášení, data na Drivu | jedna služba, jedno přihlášení, soubory vidím i v Drivu, kalendář zadarmo k tomu | sync každé ~3 s, ne úplně okamžitě; na iPhonu občas znovu přihlásit |
| B – poznámky v Supabase, soubory na Drivu | dvě služby | poznámky úplně živě | dvě přihlášení, složitější údržba |
| C – vše v Supabase | jedna služba bez Drivu | živě, stabilní přihlášení | kalendář stejně potřebuje Google, soubory nejsou v Drivu |

Vybral jsem A, protože splňuje „max pár vteřin“ a je nejjednodušší na údržbu.

## Jak to bude postavené

**Hosting:** GitHub repozitář `poznamky`, zapnuté GitHub Pages.
Čisté HTML + CSS + JavaScript, bez buildování, takže se to dá upravovat i ručně.

**Přihlášení:** Google Identity Services (přihlášení Googlem přímo v prohlížeči).
Oprávnění:
- `drive.file` – stránka vidí jen soubory, které sama vytvořila nebo nahrála.
  Zbytek mého Drivu nevidí. *(moje volba, viz Otevřené otázky)*
- `calendar.readonly` – jen čtení kalendáře.

Přihlášení platí cca 1 hodinu, potom se stránka zkusí potichu přihlásit znovu. Když to
nejde (hlavně iPhone), ukáže tlačítko „Přihlásit znovu“. Text, který píšu, se mezitím neztratí.

**Data na Drivu:**
```
Poznámky (web)/
  Škola/
    Elektro – zapojení.txt
    datasheet.pdf
  Osobní/
    nákup.txt
  Výplatní pásky/
    2026-11.pdf
```
Složka na webu = složka na Drivu. Poznámka = soubor `.txt`. Nahrané soubory leží ve stejné složce.

**Synchronizace:**
- Když je stránka otevřená a vidím ji, každé 3 s se zeptá Drivu „co se změnilo?“ (Drive Changes API).
- Psaní se ukládá automaticky 1 s po tom, co přestanu psát.
- Když se poznámka změní na jiném zařízení a já ji zrovna neupravuju, prostě se načte nová verze.
- Když ji zrovna upravuju na dvou místech zároveň: moje verze se nepřepíše, ukáže se upozornění
  „Změněno na jiném zařízení“ a vyberu si, kterou verzi nechat (druhá se uloží jako kopie).

**Soubory:**
- Nahrání tlačítkem nebo přetažením, limit 50 MB.
- PDF a obrázky se ukážou přímo na stránce, Word/Excel/PowerPoint se otevřou v náhledu Google Drivu.

**Výplatní pásky:**
- Speciální složka „Výplatní pásky“, seznam seřazený od nejnovější.
- Tlačítko „Otevřít Výplatní lístek“ → aplikace v App Store
  (https://apps.apple.com/cz/app/v%C3%BDplatn%C3%AD-l%C3%ADstek/id1122658747).
  Verzi pro Android jsem nenašel, na Androidu bude tlačítko skryté.

**Kalendář:**
- Panel „Nadcházející akce“: nejbližších 10 akcí z hlavního kalendáře na 14 dní dopředu,
  obnovuje se každých 5 minut.

**PairDrop:**
- Tlačítko, které otevře https://pairdrop.net v nové kartě. Zařízení na stejné wifi se najdou samy.

**Vzhled:**
- Česky. Na počítači tři sloupce (složky | poznámky | editor), na mobilu jeden sloupec.
- Světlý/tmavý režim podle systému.
- Manifest + ikona, aby to šlo „Přidat na plochu“ na iOS, Androidu i Windows.

## Co musím udělat já (jednou)

1. Google Cloud Console: nový projekt, zapnout Google Drive API a Google Calendar API.
2. Obrazovka souhlasu OAuth: typ „External“, režim „Testing“, přidat sebe jako testovacího uživatele.
3. Vytvořit OAuth Client ID (typ Web) s povolenou adresou `https://<moje-jmeno>.github.io`.
4. Client ID poslat Claudovi (není tajné, může být v kódu).
5. Na GitHubu zapnout Pages pro repozitář `poznamky`.

Při prvním přihlášení Google ukáže „Aplikace není ověřená“. Je to moje vlastní aplikace,
takže kliknu na Pokračovat.

## Co nechávám na tom, kdo to bude stavět

- Přesný vzhled, barvy, ikony.
- Jak přesně vypadá dialog při konfliktu verzí.
- Řazení poznámek (výchozí: naposledy upravené nahoře).

## Vyřešené otázky

1. `drive.file` stačí – soubory nahrané mimo stránku se na ní ukazovat nemusí. (schváleno 9. 12.)
2. Repozitář: `VM0109/Poznamky-APP`, adresa stránky `https://vm0109.github.io/Poznamky-APP/`,
   povolený původ pro OAuth: `https://vm0109.github.io`.

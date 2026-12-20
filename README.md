# Kurs ETH: cykle i sygnały

Aplikacja na telefon (PWA: instaluje się z przeglądarki na ekranie początkowym, bez sklepu).

## Co robi
- **Bieżący kurs** ETH w USD i PLN, wykres 7 dni / miesiąc / rok / całość (od 2017), odświeżanie co minutę.
- **Cykl 4-letni**: wyznacza szczyty i dna poprzednich cykli halvingowych z danych i pokazuje, w której fazie jesteśmy.
- **Fale krótkie**: analiza widmowa ostatnich 18 miesięcy znajduje powtarzalne fale (np. 127 i 178 dni) i przewiduje najbliższy dołek i szczyt.
- **Sezonowość**: średnia zmiana kursu w każdym miesiącu.
- **Krótki termin** (kilka do kilkunastu dni): sygnał trendowy z progami kupna i sprzedaży, test z opłatami Revolut (Revolut X i plany aplikacji).
- **Sugestia długoterminowa** od „Sprzedawaj” do „Kupuj” (wynik od -100 do +100) i docelowy udział ETH w portfelu (0 do 100%).
- **Portfel**: wpisujesz, ile masz ETH i gotówki, aplikacja mówi, ile kupić lub sprzedać.
- **Procent składany**: test strategii na historii (reinwestycja całego zysku) w porównaniu z „kup i trzymaj” i zakupami co miesiąc.
- **Kalendarz** decyzji Fed, inflacji CPI i raportów z rynku pracy USA na 2027 (z federalreserve.gov i bls.gov) plus własne wydarzenia.
- **Ostrzeżenia**: zmiana sugestii, zbliżający się cykliczny dołek lub szczyt, dane makro (dzień i 2 godziny przed), ruch o 7%+ w dobę.

## Uruchomienie na telefonie
Pliki trzeba umieścić pod adresem https (np. GitHub Pages lub Netlify Drop: przeciągnij folder na https://app.netlify.com/drop).
Potem otwórz adres na telefonie i wybierz „Dodaj do ekranu początkowego” (iPhone: Safari → Udostępnij; Android: Chrome → menu).

## Powiadomienia przy zamkniętej aplikacji
1. Zainstaluj aplikację **ntfy** (Android / iPhone) i zasubskrybuj temat `eth-eaf8651563`.
2. Żeby zmienić temat, dodaj w repozytorium sekret `NTFY_TOPIC` (Settings → Secrets and variables → Actions) i wpisz go też w zakładce Alerty.
3. Workflow `.github/workflows/alerts.yml` uruchamia `alerts/check.mjs` co 30 minut i wysyła nowe ostrzeżenia.
   Test lokalny: `node alerts/check.mjs --dry`.

## Ważne
To narzędzie statystyczne, nie porada inwestycyjna. Cykle z przeszłości nie muszą się powtórzyć,
a test historyczny nie gwarantuje przyszłych wyników.

## Czy masz teraz ETH
W aplikacji przełącz „Mam ETH / Nie mam ETH” na ekranie Sygnał. Automat w tle czyta to samo z pliku
`alerts/position.json` (`{ "mam_eth": false }`): zmień tam `false` na `true` po zakupie (GitHub → plik → ołówek → Commit).

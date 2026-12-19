// Slownik bramki polskich znakow: czeste slowa interfejsu w poprawnej pisowni. Zapis bez znakow (klucz) liczy skrypt, wiec klucz
// i poprawka nie rozjada sie recznie. Wchodzi tylko slowo, ktore po zdjeciu znakow nie jest innym slowem polskim ani angielskim
// (dlatego nie ma tu „że”, „są”, „też”, „odpowiedź”, „opłata”, „twoją”). „Sie” to niemieckie slowo, wiec „się” stoi tylko
// w parach slow zapisanych z lacznikiem.

const SLOWA = `
  błąd błędu błędem błędy błędów błędny błędna błędne
  hasło hasła hasłem haseł
  użytkownik użytkownika użytkownikiem użytkownicy użytkowników użytkowniku
  powód powodów powrót wróć wrócić
  łącznie łączna łączny łączenie połącz połączenie połączenia połączono rozłącz
  spróbuj spróbować próbuj ponów
  wyślij wyślemy wysłać wysłano wysłany wysłana wysłane wysłaliśmy wysyłanie wysyłka wysyłki prześlij przesłano przesłany przesyłanie
  usuń usunąć usunięto usunięty usunięta usunięte usunięcia
  dodać zapisać edytować anulować wybrać zmienić zmień zmieniać zmianę kliknąć naciśnij
  zaloguj-się zalogować zalogowałeś zarejestruj-się zarejestrować wylogować skontaktuj-się wyloguj-się dowiedz-się zapisz-się wypisz-się
  proszę dziękujemy dziękuję prośba prośbę
  może możesz można możliwe możliwość możliwości niemożliwe
  będzie być został została zostało zostały zostać
  więcej większy większa większe wyższy niższy wyżej niżej powyżej poniżej
  również już jeśli jeżeli ponieważ także później wcześniej żaden żadna żadne żadnych
  który która które których którego której każdy każda każde każdego każdej niektóre wszędzie
  udało powiodło działa działanie działania wystąpił wystąpiła wystąpiło
  sprawdź potwierdź zatwierdź wyczyść odśwież zakończ zakończono zakończony zakończona zakończone zakończenie zakończenia
  rozpoczęcie rozpoczęcia rozpoczęto rozpocząć początek początku kończy końcowy skończ
  utwórz utworzyć wprowadź wprowadzić uzupełnij wypełnij wypełnić przywróć przywrócić wyświetl wyświetlanie wyświetlić udostępnij
  otwórz otworzyć przejdź wejdź wyjdź rozwiń zwiń dołącz dołączono załącz załącznik załączniki załączników załaduj
  włącz włączone włączony włączona wyłącz wyłączone wyłączony wyłączona przełącz przełącznik
  ładowanie ładuje
  dostęp dostępu dostępny dostępna dostępne niedostępny niedostępna niedostępne
  następny następna następne następnie następnego
  nieprawidłowy nieprawidłowa nieprawidłowe nieprawidłowo prawidłowy prawidłowa prawidłowe prawidłowo
  wygasł wygasła wygasło niewłaściwy niewłaściwe właściwy właściwa właściwe właściciel właściciela własny własna własne
  wiadomość wiadomości ilość ilości wartość wartości długość długości szerokość wysokość miejscowość treść treści część części
  płatność płatności płatne płatny bezpłatny bezpłatne bezpłatnie opłaty zapłać zapłacono zapłacić
  zamówienie zamówienia zamówień zamów złóż złożone zgłoszenie zgłoszenia zgłoszeń zgłoś
  imię nazwę płeć województwo urządzenie urządzenia urządzeń tożsamość
  szczegóły szczegółowe podgląd podglądu wyjaśnienie wyjaśnienia źródło źródła język języka
  miesiąc miesiąca miesiące miesięcy miesięcznie tydzień dzień godzinę sekundę
  poniedziałek środa piątek styczeń kwiecień wrzesień październik grudzień
  zdjęcie zdjęcia zdjęć główna główny główne głównej górny górna
  punktów wyników uczestników kursów pytań osób plików produktów klientów dokumentów elementów egzaminów
  pozostało pozostały pozostałe podejście podejścia zdałeś zdałaś ukończ ukończono ukończony ukończone ukończenie
  uprawnień ustawień ustawić powiadomień znaleźć szukać polubień zaproszeń
  swój mój twój
  zgodę regulaminów prywatności aktualności oznaczyć
  wstrzymać wznowić przedłuż przedłużyć odrzucić zaakceptować przypisać
  stronę wczytać żeby znaków narzędzia narzędzi narzędzie pobrać członków zobaczyć ręcznie mieć dziś jesteś mogą mogę mógł możemy niż
  sprawdzić pełny potwierdzić najwyżej wkrótce działają działać działalności usługa usługi skrzynkę sposób ktoś wyłącznie wybór użyj użyć
  używać używamy dużo duży mało cały całość długo dłużej długi bezpieczeństwo kolejność każdym według załóż założyć powiódł powiodła miesiącu
  jakość jakości zarządzanie odświeżyć pomyślnie połączyć wycofać cofnąć cofnięcia wcześniejsze dopóki przesuń przeciągnij odrzuć odrzucił
  osobę przeglądarki przeglądarce przeglądanie przeglądaj liczbę korzystać korzyści przykład żadnej dokładnie poproś skopiować
  ważny ważne poprawić odpowiedzialność obsługa pomiń określ znaleźliśmy było była bądź pokazać którym ogólne skontaktować aktywności
  zamknięte prywatność niezbędne wgrać widać przejść publikować robić społeczność błędami zakończyć
`

/** @param {string} tekst @returns {string} tekst bez polskich znakow (`ł` nie rozklada sie w NFD, stad osobna podmiana) */
export function bezZnakow(tekst) {
  return tekst.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ł', 'l').replaceAll('Ł', 'L')
}

/** @type {ReadonlyMap<string, string>} zapis bez znakow -> poprawny; para slow ma w kluczu spacje */
export const SLOWNIK = new Map(SLOWA.trim().split(/\s+/).map((s) => s.replaceAll('-', ' ')).map((s) => [bezZnakow(s), s]))

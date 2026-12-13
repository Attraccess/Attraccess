#pragma once

#include "messages.catalog.introductions.hpp"

// Balance, prices, running cost and top-up (ATT-1570). They follow the introduction texts in the Message enum, in
// this order, and close it. Amounts ({0}) come formatted from the server; the words match the web app's.
namespace FirmwareI18n {
inline constexpr Entry billingCatalog[] = {
    // "My balance"
    {Message::MyBalance, "Mein Guthaben", "My balance"},
    {Message::CurrentBalance, "Aktuelles Guthaben", "Current balance"},
    {Message::TopUpBalance, "Guthaben aufladen", "Top up balance"},
    {Message::BalanceIsNegative, "Ihr Guthaben ist im Minus. Laden Sie auf, bevor Sie eine kostenpflichtige Maschine starten.", "Your balance is negative. Top up before you start a machine that costs money."},
    {Message::RunningSessionsNotDeducted, "Laufende Sitzungen sind noch nicht abgezogen.", "Running sessions are not deducted yet."},
    {Message::NoTopUpAtThisReader, "An diesem Leser können Sie nicht aufladen. Bitte wenden Sie sich an die Verwaltung.", "You cannot top up at this reader. Please contact the administration."},
    // The short price on the list and the details. {0} and {1}: amounts or parts of the price.
    {Message::Price, "Preis", "Price"},
    {Message::PricePerMinuteShort, "{0}/Min.", "{0}/min"},
    {Message::PricePerOperatingMinuteShort, "{0}/Betriebsmin.", "{0}/oper. min"},
    {Message::PriceJoin, "{0} + {1}", "{0} + {1}"},
    {Message::PriceAndMore, "{0} + weitere", "{0} + more"},
    {Message::PriceByMeter, "Preis nach Zähler", "Metered price"},
    {Message::PriceByExtraItems, "Preis nach Zusatzposten", "Price by extra items"},
    // Where not even the first amount fits.
    {Message::PriceSeeDetails, "Preis: siehe Details", "Price: see details"},
    // {0}: the short price, {1}: the person's billing factor in percent.
    {Message::PriceWithFactor, "{0} · {1} %", "{0} · {1}%"},
    // The price page
    {Message::Prices, "Preise", "Prices"},
    {Message::PricePerUse, "Pro Nutzung", "Per use"},
    {Message::PricePerMinute, "Pro Minute", "Per minute"},
    {Message::PricePerOperatingMinute, "Pro Betriebsminute", "Per operating minute"},
    {Message::PricePerMeterUnit, "{0}, pro Einheit", "{0}, per unit"},
    {Message::ExtraItem, "{0} (Zusatzposten)", "{0} (extra item)"},
    {Message::MoreRows, "und {0} weitere", "and {0} more"},
    {Message::FactorOnPrices, "Sie zahlen {0} % dieser Preise.", "You pay {0}% of these prices."},
    {Message::StartedMinutesCountInFull, "Angefangene Minuten zählen voll.", "Started minutes count in full."},
    {Message::KnownDuringUseOnly, "Betriebszeit und Zählerwerte stehen erst während der Nutzung fest.", "Operating time and meter readings are only known during use."},
    // The running cost
    {Message::CostSoFar, "Kosten bisher", "Cost so far"},
    {Message::CostAbout, "ca. {0}", "approx. {0}"},
    // Parts of a row's label: "21 Min. \u00d7 0,25 EUR", "Strom: 2,4 \u00d7 0,35 EUR", "Strom: Ihr Anteil 1,2".
    {Message::CostMinutes, "{0} Min.", "{0} min"},
    {Message::CostRate, "\u00d7 {0}", "\u00d7 {0}"},
    {Message::CostMeterShare, "Ihr Anteil {0}", "your share {0}"},
    {Message::CostFactor, "Zahlungsfaktor {0} %", "Billing factor {0}%"},
    {Message::CostEstimated, "Geschätzt", "Estimated"},
    {Message::CostIsAnEstimate, "Schätzung. Abgerechnet wird beim Beenden.", "Estimate. You are charged when you end the session."},
    {Message::CostNotIncluded, "Noch nicht enthalten: {0}.", "Not included yet: {0}."},
    {Message::CostOperatingTime, "Betriebszeit", "operating time"},
    {Message::ListJoin, "{0}, {1}", "{0}, {1}"},
    {Message::CostMoreParts, "weitere", "more"},
    {Message::CostShareProvisional, "Ihr Anteil ist vorläufig, bis zur nächsten Messung.", "Your share is provisional until the next reading."},
    {Message::CostNamedShareProvisional, "Ihr {0}anteil ist vorläufig, bis zur nächsten Messung.", "Your share of {0} is provisional until the next reading."},
    {Message::CostAfterUse, "Erst nach der Nutzung", "Only after use"},
    {Message::CostSinceSplit, "Seit der letzten Aufteilung", "Since the last split"},
    {Message::CostEarlierPartsCharged, "Frühere Abschnitte sind schon abgerechnet.", "Earlier parts are already charged."},
    // Two notes that share one paragraph.
    {Message::Sentences, "{0} {1}", "{0} {1}"},
    // Topping up
    {Message::BalanceLine, "Guthaben: {0}", "Balance: {0}"},
    {Message::OtherAmount, "Anderer Betrag", "Other amount"},
    {Message::OtherAmountHint, "Betrag eingeben, dann am Terminal bezahlen.", "Enter an amount, then pay at the terminal."},
    {Message::SendingTopUp, "Bitte warten \u2026", "Please wait \u2026"},
    {Message::TopUpToContinue, "Laden Sie auf, um die Aktion auszuführen.", "Top up to carry out the action."},
    {Message::ErrorTopUpInProgress, "Es läuft schon eine Aufladung", "A top-up is already running"},
    {Message::PayAtTheTerminal, "Bitte am Terminal bezahlen", "Please pay at the terminal"},
    // {0}: the amount, {1}: the terminal's name.
    {Message::AmountAtNamedTerminal, "{0} am Zahlungsterminal \u201e{1}\u201c.", "{0} at the payment terminal \u201c{1}\u201d."},
    {Message::AmountAtTerminal, "{0} am Zahlungsterminal.", "{0} at the payment terminal."},
    {Message::WaitingForPayment, "Wir warten auf die Zahlung.", "We are waiting for the payment."},
    {Message::ToppedUp, "Aufgeladen", "Topped up"},
    {Message::AmountIsOnYourAccount, "{0} sind auf Ihrem Konto.", "{0} is on your account."},
    {Message::NewBalance, "Neues Guthaben: {0}", "New balance: {0}"},
    {Message::NotPaid, "Nicht bezahlt", "Not paid"},
    {Message::PaymentCancelledOrDeclined, "Die Zahlung wurde abgebrochen oder abgelehnt. Ihr Guthaben ist unverändert.", "The payment was cancelled or declined. Your balance is unchanged."},
    {Message::Again, "Nochmal", "Again"},
    {Message::PaymentStillOpen, "Zahlung noch offen", "Payment still open"},
    {Message::PaymentWillAppear, "Wir haben noch kein Ergebnis. Sobald die Zahlung bestätigt ist, erscheint sie in Ihrem Guthaben.", "We have no result yet. Once the payment is confirmed, it appears in your balance."},
};
static_assert(sizeof(catalog) / sizeof(Entry) + sizeof(cardRelayCatalog) / sizeof(Entry) +
                      sizeof(networkStatusCatalog) / sizeof(Entry) + sizeof(sessionUsersCatalog) / sizeof(Entry) +
                      sizeof(btSetupCatalog) / sizeof(Entry) + sizeof(sessionDurationCatalog) / sizeof(Entry) +
                      sizeof(formImagesCatalog) / sizeof(Entry) + sizeof(secureConversionCatalog) / sizeof(Entry) +
                      sizeof(maintenanceCatalog) / sizeof(Entry) + sizeof(projectSwitchCatalog) / sizeof(Entry) +
                      sizeof(manageCatalog) / sizeof(Entry) + sizeof(introductionsCatalog) / sizeof(Entry) +
                      sizeof(billingCatalog) / sizeof(Entry) ==
                  static_cast<size_t>(Message::Count),
              "every firmware message needs a catalog entry, in enum order");
} // namespace FirmwareI18n

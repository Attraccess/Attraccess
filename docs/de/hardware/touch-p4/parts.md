# Bauteile und Beschaffung

<!-- llms-description: Lebenszyklus, freigegebene Alternativen, Beschaffungsplan, Kosten und Beschaffungsrisiken der Bauteile auf der Touch-P4-Platine. -->

Was jeder IC und jedes Modul auf der Platine ist, ob sein Hersteller es noch fertigt, was es ersetzen
kann, wie man die Bauteile beschafft, die JLCPCB nicht führt, und was die Platine kostet. Für alle, die
Bauteile bestellen oder ändern.

Die Stücklisten in `fab/jlcpcb/` tragen dieselben Daten je Zeile (Spalten Manufacturer, Description,
Alternate, Lifecycle). Die Daten liegen in `scripts/bootstrap/parts_info.py`. Lebenszyklus, Bestand und
Preise wurden im November 2026 abgelesen; prüfen Sie sie vor einer Bestellung erneut.

## Lebenszyklus der ICs und Module

Der eigene Status des Herstellers, wo der Hersteller einen veröffentlicht, sonst der Bauteilstatus, den
DigiKey zeigt. „Nicht angegeben“ heißt, dass keiner einen nennt; der Lagerbestand bei LCSC ist dann das
einzige Signal. Für kein Bauteil liegt eine Abkündigung (End of Life) oder Last-Time-Buy-Mitteilung
seines Herstellers vor.

| Bauteil                                   | Ref                          | Status                                                                                                                                                              | Quelle                                                                                                        |
| ----------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Espressif ESP32-P4NRW32X                  | U201                         | Serienfertigung. Die Varianten ohne X (NRW32, NRW16) sind EOL: Bestellen Sie das X                                                                                  | [products.espressif.com](https://products.espressif.com/)                                                     |
| Espressif ESP32-C5-MINI-1-N4-V1.2         | U301                         | Serienfertigung: Sein Datenblatt ist v1.4, ein offizieller Release, den Espressif „for products in mass production“ herausgibt (Datenblatt, „Datasheet Versioning“) | [Datenblatt](https://documentation.espressif.com/esp32-c5-mini-1_mini-1u_datasheet_en.pdf)                    |
| Winbond W25Q128JVSIQ                      | U203                         | Aktiv                                                                                                                                                               | [DigiKey](https://www.digikey.com/en/products/detail/winbond-electronics/W25Q128JVSIQ/5803943)                |
| IC Plus IP101GRI                          | U401                         | nicht angegeben (auf der Website des Herstellers gelistet)                                                                                                          | [icplus.com.tw](https://www.icplus.com.tw/products/1?locale=en)                                               |
| Tokmas PN5321A3HN                         | U501                         | nicht angegeben                                                                                                                                                     | keine gefunden                                                                                                |
| NXP PN5321A3HN/C106 (Alternative zu U501) |                              | **Not Recommended for New Designs**; NXP verweist auf den PN7160                                                                                                    | [nxp.com](https://www.nxp.com/products/PN5321A3HN)                                                            |
| TI TLV62569DBVR                           | U103, U202, U302             | ACTIVE                                                                                                                                                              | [ti.com](https://www.ti.com/product/TLV62569/part-details/TLV62569DBVR)                                       |
| TI TPS259470ARPWR                         | U105                         | ACTIVE                                                                                                                                                              | [ti.com](https://www.ti.com/product/TPS25947/part-details/TPS259470ARPWR)                                     |
| TI LM74700QDBVRQ1                         | U106, U107                   | ACTIVE                                                                                                                                                              | [ti.com](https://www.ti.com/product/LM74700-Q1/part-details/LM74700QDBVRQ1)                                   |
| TI TLV803SDBZR                            | U204                         | ACTIVE                                                                                                                                                              | [ti.com](https://www.ti.com/product/TLV803)                                                                   |
| Diodes AP63205WU-7                        | U104                         | Aktiv                                                                                                                                                               | [DigiKey](https://www.digikey.com/en/products/result?keywords=AP63205WU-7)                                    |
| Diodes AP3032KTR-G1                       | U601                         | Aktiv                                                                                                                                                               | [DigiKey](https://www.digikey.com/en/products/result?keywords=AP3032KTR-G1)                                   |
| TI TCA9554PWR                             | U602                         | ACTIVE                                                                                                                                                              | [ti.com](https://www.ti.com/product/TCA9554/part-details/TCA9554PWR)                                          |
| TI SN74LV1T125DBVR                        | U701                         | ACTIVE                                                                                                                                                              | [ti.com](https://www.ti.com/product/SN74LV1T125/part-details/SN74LV1T125DBVR)                                 |
| TI TPS2553DBVR                            | U705                         | ACTIVE                                                                                                                                                              | [ti.com](https://www.ti.com/product/TPS2553/part-details/TPS2553DBVR)                                         |
| ST LIS2DH12TR                             | U702                         | Aktiv                                                                                                                                                               | [DigiKey](https://www.digikey.com/en/products/result?keywords=LIS2DH12TR)                                     |
| TI DRV5032FADBZR                          | U703                         | ACTIVE                                                                                                                                                              | [ti.com](https://www.ti.com/product/DRV5032/part-details/DRV5032FADBZR)                                       |
| Vishay VCNL4040M3OE                       | U704                         | Aktiv. Das Suffix -H3 ist abgekündigt: nicht bestellen                                                                                                              | [DigiKey](https://www.digikey.com/en/products/detail/vishay-semiconductor-opto-division/VCNL4040M3OE/5171283) |
| ST USBLC6-2SC6                            | U101, U603, U604             | Aktiv                                                                                                                                                               | [DigiKey](https://www.digikey.com/en/products/detail/stmicroelectronics/USBLC6-2SC6/1040559)                  |
| SDAPO DP9900M-5V                          | U102                         | nicht angegeben (als aktuelles Produkt gelistet)                                                                                                                    | [sdapo.com](https://www.sdapo.com/show/102.html)                                                              |
| Silvertel Ag9905M (Alternative zu U102)   |                              | nicht als NRND markiert; unter „Extended Range“ geführt                                                                                                             | [silvertel.com](https://silvertel.com/Ag9900/)                                                                |
| AOS AO3400A                               | Q701                         | Full Production                                                                                                                                                     | [aosmd.com](https://aosmd.com/products/mosfets/low-voltage-mosfets-12v-30v/ao3400a)                           |
| Infineon IRLML0030TRPBF                   | Q101, Q102                   | Aktiv                                                                                                                                                               | [DigiKey](https://www.digikey.com/en/products/result?keywords=IRLML0030TRPBF)                                 |
| HanRun HY931147C                          | J401                         | nicht angegeben                                                                                                                                                     | keine gefunden                                                                                                |
| Hirose FH12-40S-0.5SH(55)                 | J601                         | Aktiv                                                                                                                                                               | [DigiKey](https://www.digikey.com/en/products/result?keywords=FH12-40S-0.5SH%2855%29)                         |
| HRO TYPE-C-31-M-12                        | J101                         | nicht angegeben                                                                                                                                                     | keine gefunden                                                                                                |
| Same Sky (CUI) PJ-002A                    | J102                         | Aktiv                                                                                                                                                               | [DigiKey](https://www.digikey.com/en/products/detail/same-sky-formerly-cui-devices/PJ-002A/96962)             |
| WAGO 250-202                              | J103                         | Aktiv                                                                                                                                                               | [DigiKey](https://www.digikey.com/en/products/detail/wago-corporation/250-202/15573398)                       |
| OPSCO SK6812MINI-E                        | D701 bis D708, D710 bis D717 | nicht angegeben                                                                                                                                                     | keine gefunden                                                                                                |
| Huaneng MLT-8530                          | BZ701                        | nicht angegeben                                                                                                                                                     | keine gefunden                                                                                                |

## Freigegebene Alternativen

Eine Alternative wird aufgeführt, wenn Pintabelle und Gehäuse ihres Herstellers zum verbauten Bauteil
passen. „Kein Bestand“ heißt: keiner bei LCSC oder JLCPCB im November 2026.

| Verbaut                                        | Alternative                            | Hinweis                                                                                                                                                                                                                                                                             |
| ---------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Winbond W25Q128JVSIQ (C97521)                  | GigaDevice GD25Q128ESIGR (C2928891)    | Gleiche SOP-8-208-mil-Pintabelle; ESP-IDF aktiviert seinen Quad-Modus                                                                                                                                                                                                               |
| IC Plus IP101GRI (C703537)                     | dasselbe Bauteil, LCSC C910373         | Nicht der IP101GRR, der die Variante für den kommerziellen Temperaturbereich ist                                                                                                                                                                                                    |
| Tokmas PN5321A3HN (C53457895)                  | NXP PN5321A3HN/C106 (C28925)           | Gegenseitige Alternativen: Tokmas kopiert die Pintabelle von NXP. Prüfen Sie auf der ersten Platine die Firmware-Version und die Antennenabstimmung                                                                                                                                 |
| TI TLV62569DBVR (C141836)                      | SGMICRO SGM61020XN5G/TR (C5153643)     | Nur für U103 und U302. Gleiche SOT-23-5-Pins, 0,6 V Referenz, 2 A: Der Teiler bleibt. Der Kernwandler U202 muss der TLV62569 bleiben ([Designnotizen](hardware/touch-p4/design-notes.md#stromversorgung))                                                                           |
| TI LM74700QDBVRQ1 (C2941042)                   | Maxinmicro MX74700T (C22468156)        | Gleiche Pins; 300 uA statt 80 uA, nicht nach Automotive-Standard qualifiziert                                                                                                                                                                                                       |
| TI TLV803SDBZR (C132016)                       | 3PEAK TPV803S-3STR (C2842356)          | Gleiche Pins; setzt bei 2,85 bis 3,00 V zurück, hält den Reset 140 bis 280 ms                                                                                                                                                                                                       |
| Infineon IRLML0030TRPBF (C67272)               | Diodes DMN3023L-7 (C443825)            | Gleiche SOT-23-Pins; 25 mOhm bei 10 V, +-20 V Gate                                                                                                                                                                                                                                  |
| Littelfuse SMBJ28CA (C151259)                  | MDD SMBJ28CA (C115825)                 | Gleiche Nennwerte                                                                                                                                                                                                                                                                   |
| R+O SS310 (C7420364)                           | MDD SS310 (C15874)                     | 100 V 3 A, 0,85 V bei 3 A; Sperrschicht für 125 C statt 150 C ausgelegt                                                                                                                                                                                                             |
| YAGEO RT0603BRD07330KL, 330 k 0,1 % (C861327)  | Uniroyal TC0325B3303T5F (C2989388)     | Gleiche Nennwerte                                                                                                                                                                                                                                                                   |
| YAGEO RT0402BRD0729K4L, 29,4 k 0,1 % (C852690) | Panasonic ERA-2AEB2942X (C2074881)     | Gleiche Nennwerte; kein Bestand. FH TD03G2942BT (C667085) hat Wert und Toleranz, ist aber 0603                                                                                                                                                                                      |
| YAGEO RT0402BRD0797K6L, 97,6 k 0,1 % (C852964) | Viking ARG02BTC9762 (C2686423)         | Gleiche Nennwerte                                                                                                                                                                                                                                                                   |
| Diodes AP63205WU-7 (C2071056)                  | SCT SCT2325TVBR (C509064)              | Gleiche Pins, fest 5 V; die Beispiele von SCT verwenden 6,8 bis 10 uH                                                                                                                                                                                                               |
| Diodes AP3032KTR-G1 (C264086)                  | MSKSEMI MSAP3032KTR-G1 (C49208388)     | Gleiche Pins und 0,2 V Rückkopplung; 1,2 MHz, PWM-Dimmung 20 kHz bis 1 MHz                                                                                                                                                                                                          |
| TI TCA9554PWR (C477924)                        | NXP PCA9554PW,118 (C17230)             | Gleicher Adressbereich 0x20 bis 0x27; nicht der PCA9554A                                                                                                                                                                                                                            |
| TI SN74LV1T125DBVR (C473338)                   | I-core AiP74LV1T125GB235.TR (C5354320) | Gleiche Pins und Eingangsschwellen                                                                                                                                                                                                                                                  |
| TI DRV5032FADBZR (C140921)                     | TI DRV5032FBDBZR (C2655033)            | Gleiche Pins, tastet mit 5 Hz statt 20 Hz ab; geringer Bestand                                                                                                                                                                                                                      |
| ST USBLC6-2SC6 (C7519)                         | ST USBLC6-2SC6Y (C2969755)             | Automotive-Qualität, gleiche Pins                                                                                                                                                                                                                                                   |
| AOS AO3400A (C20917)                           | UMW AO3400A (C347475)                  | Gleiche SOT-23-Pins und Nennwerte                                                                                                                                                                                                                                                   |
| HRO TYPE-C-31-M-12 (C165948)                   | HRO TYPE-C-31-M-12A (C5337088)         | Identische Zeichnung und identisches Land Pattern                                                                                                                                                                                                                                   |
| CUI PJ-002A (C3096082)                         | Same Sky PJ-002AH (C2961147)           | Identische Zeichnung und identisches Land Pattern                                                                                                                                                                                                                                   |
| OPSCO SK6812MINI-E (C5149201)                  | OPSCO SK6812MINI-EA (C5378731)         | Gleiches Datenblatt bis auf die Teilenummer                                                                                                                                                                                                                                         |
| Huaneng MLT-8530 (C94599)                      | XHXDZ SMD8530-16 ohm (C49246948)       | 16 Ohm, 2,7 kHz, gleiche Größe; prüfen Sie, welches Pad + ist                                                                                                                                                                                                                       |
| ESP32-C5-MINI-1-N4-V1.2 (C54951860)            | ESP32-C5-MINI-1-N4 (C50346179)         | Dasselbe Modul ohne das Revisionssuffix gelistet; kein Bestand. Das ESP32-C5-MINI-1-N8R2 hat die gleichen Pins und dasselbe Land Pattern (8 MB Flash, 2 MB PSRAM an IO15, der hier offen ist), ist aber weder bei JLCPCB noch bei LCSC zu haben                                     |
| ESP32-P4NRW32X (C54540373)                     | ESP32-P4NRW16X (JLCPCB C55820335)      | 16 MB PSRAM: Die Firmware muss passen; kein Bestand                                                                                                                                                                                                                                 |
| SDAPO DP9900M-5V (C5380106)                    | Silvertel Ag9905M                      | Gleiche Pintabelle und Pinpositionen (SDAPO-Datenblatt Abschnitt 4.1, Silvertel Ag9900 Abb. 3). Nur die Ag9905-M und Ag9905-MT passen; die -MTB und -LPB haben fünf Pins in anderer Reihenfolge. Prüfen Sie seine Einbauhöhe gegen das Gehäuse, das 13,9 mm lässt. Nicht bei JLCPCB |

Keine Alternative gefunden für:

- den IP101GRI von einem anderen Hersteller;
- den LIS2DH12TR: Der SC7A20H sieht ähnlich aus, hat aber eine andere Pinreihenfolge und würde VDD auf
  ein Massepad legen; der IIS2DHTR von ST passt, hatte aber ein Stück auf Lager. Der LIS2DE12TR von ST
  (C155639) passt unverändert auf die Platine (gleiche LGA-12-Pins, I2C-Adresse und WHO_AM_I 0x33),
  liefert aber nur 8-Bit-Daten (OUT_X_H, OUT_Y_H, OUT_Z_H; 15,6 mg je Digit bei ±2 g), was für die
  Manipulationserkennung genügt. Er hatte im November 2026 ein Stück auf Lager und im Dezember 2026 126,
  als der LIS2DH12TR bei JLCPCB und LCSC ausverkauft war;
- den VCNL4040, den HY931147C (seine PoE-Brücken sind ungewöhnlich), den FH12-40S (kein identisches Land
  Pattern) und den WAGO 250-202;
- den eFuse TPS259470A: Der TPS259470LRPWR von TI hat die gleichen Pins, schaltet aber nach einem Fehler
  dauerhaft ab und hatte keinen Bestand;
- den LED-Versorgungsschalter TPS2553DBVR: Der TPS2553DBVR-1 von TI (C111738) hat die gleichen Pins, schaltet
  aber nach einem Fehler dauerhaft ab, sodass der Ring bis zum nächsten Einschalten dunkel bliebe.

Die Stücklisten nennen eine Alternative für die anderen kleinen Diskreten (Dioden, Ferrite, Quarze,
Sicherungen, Induktivitäten, Elektrolytkondensatoren). Einfache Widerstände und Kondensatoren nehmen jedes
Bauteil mit gleichem Wert, gleicher Spannungsfestigkeit und gleichem Gehäuse.

## Bauteile, die JLCPCB nicht führt

- **ESP32-P4NRW32X (U201)**: keiner bei JLCPCB oder LCSC; Espressif ist der einzige Hersteller. Bestellen
  Sie über das Global Sourcing von JLCPCB (es kauft bei Espressifs Distributoren und hält die Bauteile für
  die Bestellung bereit) oder senden Sie eine Kundenbeistellung.
  JLCPCB bietet ihn auf der Bauteilseite eventuell auch als Vorbestellung an: Sie zahlen einen Schätzpreis,
  JLCPCB legt innerhalb von 48 Stunden den endgültigen Preis fest und erstattet oder berechnet die Differenz,
  und ab dann lässt sich die Vorbestellung nicht mehr stornieren. Im Dezember 2026 nannte JLCPCBs Lieferant
  40 Arbeitstage für eine Vorbestellung, und JLCPCB bat per E-Mail, diese Lieferzeit zu bestätigen (wer
  ablehnt, bekommt die Vorbestellung storniert und erstattet). Die Bauteile kamen dann nach zweieinhalb Wochen
  an; die genannte Zeit ist also eine Obergrenze, planen Sie aber mit ihr. Distributoren waren
  damals nicht schneller: DigiKey hatte keinen und erwartete Bestand im Mai 2027 (23 Wochen Lieferzeit ab Werk),
  Mouser führte ihn nicht. Nur Broker zeigten Bestand; deren Chips können gefälscht oder umgelabelt sein, kaufen
  Sie dort also nur mit nachvollziehbarem Date Code und Silizium-Revision. JLCPCB mischt für dieselbe
  Teilenummer keine Vorbestellung mit eigenen Beistellteilen in einem Bestückungsauftrag. Der Bestückungsauftrag lässt sich erst
  abschicken, wenn die Bauteile in Ihrer JLCPCB-Bauteilbibliothek liegen; bestellen Sie sie also zuerst.
  Bestellen Sie 10 % mehr als Platinen plus 5 Stück für Nacharbeit und behalten Sie die Reserve. Die
  Bestellung muss NRW32X nennen (Silizium v3.x): Die Varianten ohne X sind abgekündigt.
- **ESP32-C5-MINI-1-N4-V1.2 (U301)**: einige hundert auf Lager, das einzige lieferbare C5-Modul mit
  Leiterplattenantenne (kein ESP32-C5-WROOM-1 in irgendeiner Variante war lieferbar). Seine Alternativen
  haben keinen Bestand. Kaufen Sie die Module für die geplante Produktion mit der ersten Bestellung oder
  lassen Sie sie über das Global Sourcing beschaffen. Der angezeigte Bestand kann von anderen Kunden
  reserviert sein: Bietet die Bauteilseite nur eine Vorbestellung an, bestellen Sie ihn vor wie den ESP32-P4.
- **DP9900M-5V (U102, nur Ethernet-Version)**: einige Dutzend auf Lager, sinkend. Reservieren Sie sie mit
  der Bestellung oder beschaffen Sie den Silvertel Ag9905M (oder -MT) über einen Distributor und prüfen
  Sie zuerst die Passung.
- **PN532 (U501)**: Das Tokmas-Bauteil und das NXP-Original passen beide, jedes mit höchstens einigen
  hundert auf Lager. NXP führt den PN532 als nicht für Neuentwicklungen empfohlen. Kaufen Sie mit der
  ersten Bestellung genug für die geplante Produktion. Planen Sie für Revision B einen aktuellen Leser-IC
  (NXP PN7160 oder ST ST25R3916); das braucht einen neuen Treiber in der Firmware (die Firmware spricht
  das Protokoll des PN532) und ein neues Anpassnetzwerk.
  Tokmas veröffentlicht nur eine Kopie von NXPs Kurzdatenblatt, und Berichte, dass sein Bauteil mit den
  üblichen PN532-Treibern läuft, fanden sich keine: Die erste Platine zeigt, ob es geht. Wenn nicht, lässt sich
  U501 mit Heißluft gegen ein NXP-Bauteil tauschen. Es ist ein QFN-40 (6 x 6 mm, Raster 0,5 mm) mit
  Mittelpad auf einer sechslagigen Platine: von unten vorheizen, die Nachbarn mit Kapton abdecken (C509 sitzt
  0,12 mm daneben, der Quarz Y501 innerhalb 1 mm) und mit 15 bis 20 Minuten je Platine rechnen. Chips dafür:
  das NXP-Bauteil als JLCPCB-Vorbestellung (C28925) oder von den verbreiteten roten PN532-Modulen genommen,
  deren Chips seit Jahren mit den üblichen PN532-Treibern laufen.
- **Schirmdeckel SHL801** (nicht von JLCPCB bestückt): nach der Zeichnung in `fab/shield/` (0,2 mm verzinnter
  Stahl, Weißblech oder Neusilber; STEP, DXF-Abwicklung und Biegetabelle) von einem Hersteller für Schirmbleche
  oder einem Blechbetrieb, der 0,2 mm verarbeitet. Phosphorbronze C5191, 0,2 mm, passt ebenfalls in die
  Klammern und braucht keine Beschichtung; Online-Fertiger führen sie oft, Weißblech dagegen nicht. Sie
  kalkulieren den Deckel als Blechbearbeitung (geschnitten und gebogen), nicht als CNC-Fräsen. Sie brauchen
  das STEP und ordnen ihm eine 2D-Zeichnung nur über den Dateinamen zu: die DXF-Abwicklung umbenannt in
  `attractap-touch-p4-shield-lid.dxf` hochladen. Rechnen Sie mit einem Angebot von Hand statt eines
  Sofortpreises. Nach dem Test von Hand in die Klammern gedrückt. Für die ersten
  Platinen, ohne einen solchen Hersteller: `fab/shield/shield-blanks-2x5.zip` ist eine JLCPCB-Schablone (0,2 mm
  Edelstahl, 92,8 x 171,2 mm), deren Öffnungen zehn flache Zuschnitte sind, jeder an vier Stegen von 0,5 mm gehalten
  (`scripts/shield_stencil.py`). Bestellnotiz: Öffnungen 1:1, keine Anpassung. Die Zuschnitte herausbrechen und von
  Hand an den Entlastungskerben biegen; der harte Schablonenstahl kann an der Biegung reißen, also zuerst einen biegen.
- **Displaypanel** (nicht von JLCPCB bestückt): ein Standardteil ohne garantierte Teilenummer.
  Vereinbaren Sie mit dem Lieferanten einen festen Typ und prüfen Sie jede Charge gegen die Zeichnung
  ([Designnotizen](hardware/touch-p4/design-notes.md#displaymontage-und-flexkabel)).

Die 3,3-V-Wandler U103 und U302 sind derselbe TLV62569 wie der Kernwandler U202: eine Stücklistenzeile,
hoher Bestand, mit dem SGM61020 als zweiter Quelle für U103 und U302.

## Kosten

### Angebot von JLCPCB

Das Angebot aus JLCPCBs Bestellablauf vom 26. November 2026, für die LAN-Version (alle Bauteile) mit dem
eingecheckten Upload-Paket: Gerber-Dateien, `bom-lan.csv`, `cpl-lan.csv`. Platinenoptionen wie unter
[Bestellen bei JLCPCB](hardware/touch-p4/development.md#bestellen-bei-jlcpcb), Standard-PCBA auf der
Oberseite, Randstreifen von JLCPCB, langsamste Fertigungszeit. In USD, umgerechnet aus JLCPCBs EUR-Preisen
zu JLCPCBs eigenem Kurs (1 USD = 0,9102 EUR). Ohne Versand, Mehrwertsteuer und Zoll und ohne das
Display-Panel, das JLCPCB nicht bestückt.

| Platinen | Leiterplatte | Bauteile | Bestückungsgebühren | Bauteile, die JLCPCB fehlen | Gesamt   | Pro Platine |
| -------- | ------------ | -------- | ------------------- | --------------------------- | -------- | ----------- |
| 5        | 94,23        | 219,47   | 190,10              | 31,04                       | 534,84   | 106,97      |
| 10       | 104,74       | 380,18   | 207,06              | 54,07                       | 746,04   | 74,60       |
| 100      | 309,53       | 2984,22  | 366,93              | 450,99                      | 4111,67  | 41,12       |
| 1000     | 2134,73      | 13785,11 | 1291,94             | 16966,66                    | 34178,43 | 34,18       |

- **Leiterplatte:** enthält die Engineering-Gebühr (33,00), die Impedanzkontrolle (33,08), ENIG und die
  Bestätigung der Produktionsdateien, ab 100 Platinen auch Test und Film.
- **Bestückungsgebühren:** Einrichtung (25,75) und Schablone (8,27) einmal pro Bestellung, das Rüsten der
  Feeder für die Extended-Bauteile (132,33 pro Bestellung), Bestückung, Handlöten der THT-Bauteile (J102,
  J103, J401), manuelle Montage, Röntgenprüfung und Verpackung.
- **Bauteile, die JLCPCB fehlen:** JLCPCBs Angebot lässt sie unbestückt; sie sind hier eingerechnet und
  müssen vor dem Bestückungsauftrag in JLCPCBs Bauteillager gekauft werden, Preis und Lieferzeit können
  sich also noch ändern.
  - Der ESP32-P4 (U201) ist bei JLCPCB und LCSC in keiner Menge vorrätig. LCSCs Preisstaffel: 6,21 (1),
    5,41 (10), 4,51 (100); JLCPCB nennt 4,47 bei 1000.
  - Bei 1000 Platinen fehlen sechs weitere Zeilen, zu JLCPCBs Listenpreis: PoE-Modul U102 (837 fehlen,
    4,50 pro Stück), PN532 U501 (877, 3,72), ESP32-C5-Modul U301 (386, 3,16), DC-Buchse J102 (85, 0,57),
    LIS2DH12 U702 (181, 0,49), Spulen L103 und L201 (926, 0,02).
- Die größten Zeilen bei 1000 Platinen sind das PoE-Modul (4,50), der ESP32-P4 (4,47), der PN532 (3,72)
  und das ESP32-C5-Modul (3,16).
- Bei 1000 Platinen schlägt JLCPCB einen 2-x-1-Nutzen vor (182 x 145,5 mm, 500 Nutzen), um die
  Bestückungskosten zu senken. Nicht angefragt.
- Die WLAN-Version lässt die Ethernet- und PoE-Bauteile weg; allein das PoE-Modul kostet 4,50 pro Platine.
- **Nach diesem Angebot** kamen für die Tap-Kachel acht SK6812MINI-E (D710 bis D717) und acht 100-nF-Kondensatoren
  (C716 bis C723) zum LED-Ring hinzu, mit Teilenummern, die die Platine schon hat: keine neue Stücklistenzeile und
  keine Feeder-Gebühr. Mit den Preisen von LCSC für die LED (0,093 je Stück ab 5, 0,048 ab 2000, November 2026)
  und JLCPCBs Bestückung je Lötstelle sind das etwa 0,8 USD je Platine bei 5 bis 10 Platinen und 0,4 bei 1000; das
  nächste Angebot bestätigt es.
- **Ebenfalls nach diesem Angebot** der LED-Versorgungsschalter: TPS2553DBVR (U705, C55266, LCSC 0,20 je Stück ab 5,
  0,11 ab 3000, November 2026), zwei 100-uF-Elektrolytkondensatoren (C725, C726) des Bauteils, das schon am Ausgang
  des PoE-Moduls sitzt, ein 100 nF und ein 91 k (R708, UNI-ROYAL 0402WGF9102TCE, C4147). Neue Zeilen: der Schalter
  (Extended: etwa 3,30 mehr Feeder-Gebühr je Bestellung), der 91 k (ob JLCPCB ihn als Basic Part führt, ist nicht
  geprüft; wenn nicht, weitere 3,30 je Bestellung) und bei der Version wifi der Elektrolytkondensator, der eine Zeile
  nur der Version lan war. Etwa 1,0 USD je Platine bei 5 Platinen, 0,6 bei 10, 0,2 bei 1000 (der zweite
  Elektrolytkondensator und die Zeile des 91 k brachten etwa 0,1 bei 5 Platinen); das nächste Angebot bestätigt es.
- **Ebenfalls nach diesem Angebot** das Trägerfilter in der LED-Datenleitung, wo sie die Lücke um die NFC-Schleife
  kreuzt: ein 2,2 k (R709) und ein 39 pF (C727), Teilenummern, die die Platine schon hat: keine neue Zeile, zwei
  Bestückungen. Die NFC-Anpassung nutzt seit Dezember 2026 kein 39 pF mehr, C727 behält diese Zeile allein.
- **Externe Prüfung, 29. November 2026** (Live-Preise und Bestand bei JLCPCB an diesem Tag, alles Extended-Bauteile):

  | Änderung                                                                             | Bauteil                                                           | Preis bei 1 / 1000                            | Bestand      | Zeilen             |
  | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------- | --------------------------------------------- | ------------ | ------------------ |
  | USB-Sicherung F101 entfernt                                                          | Bourns MF-MSMF200L-2 (C89650)                                     | -0,052 / -0,032                               |              | -1                 |
  | C725, C726 Festpolymer statt des FOSAN-Elektrolytkondensators                        | DMBJ JBLM2101M016C058RTM (C19270701)                              | je 0,154 / 0,096 (vorher 0,037 / 0,024)       | 3336         | neue Zeile         |
  | C103 (lan) Festpolymer statt desselben Elektrolytkondensators                        | APAQ 160AV5K101M0645C (C54864097)                                 | 0,160 / 0,093 bei 1500 (vorher 0,037 / 0,024) | 1841         | neue Zeile (lan)   |
  | FOSAN FVH016ADA101M0654 nicht mehr verwendet                                         | (C7469977)                                                        |                                               |              | -1                 |
  | C122 100 nF / 50 V am DC-Wandler                                                     | Samsung CL05B104KB54PNC (C307331), das Bauteil der idealen Dioden | 0,008 / 0,006                                 | 20 Millionen | keine              |
  | C120 Hybridkondensator statt des Nichicon-Elektrolytkondensators (30. November 2026) | Panasonic EEHZA1H330XP (C178637)                                  | 0,571 / 0,287 (vorher 0,173 / 0,093)          | 1495         | ersetzt eine Zeile |
  | R120 Dämpfungswiderstand (30. November 2026)                                         | UNI-ROYAL 25121WF330LT4E (C25468)                                 | 0,037 / 0,023                                 | 30845        | neue Zeile         |

  Je Platine +0,63 USD (wifi) und +0,75 (lan) bei 5 Platinen, +0,34 und +0,41 bei 1000 (C120 und R120 allein: +0,44
  und +0,22). Die Version wifi hat so viele Extended-Zeilen wie vorher, die Version lan eine mehr (etwa 3 USD
  Feeder-Gebühr je Bestellung).

- **Schirmung über dem MCU** (zweite externe Prüfung, Punkt 1, Dezember 2026;
  [Designnotizen](hardware/touch-p4/design-notes.md#schirmung-über-dem-mcu)):
  - Neun Klammern ICT ICSRC6508SFR (C238199), ein Extended-Bauteil, am 3. Dezember 2026 bei JLCPCB 1.018.797 auf
    Lager, 0,0217 je Stück bis 199, 0,0205 ab 200, 0,0173 ab 10.000. Neun je Platine: 0,20 USD bei 5 Platinen, 0,18
    bei 1000, dazu JLCPCBs Bestückung je Lötstelle. Eine neue Zeile: etwa 3,30 USD Feeder-Gebühr je Bestellung (0,66
    je Platine bei 5 Platinen, bei 1000 kaum der Rede wert). Aus JLCPCBs Teileliste, noch nicht aus einem
    Bestellangebot.
  - Der Deckel (SHL801) ist kein JLCPCB-Teil: ein Biegeteil nach `fab/shield/`, von Hand aufgesetzt. **Schätzung,
    kein Angebot:** JLCCNCs Blechfertigung beginnt bei 0,5 mm, zu dick für die Wand von 0,2 mm, die die Klammern
    aufnehmen; dort lässt er sich also nicht anfragen. Fotogeätzt und gebogen von einem Hersteller von Schirmblechen
    sind einige USD je Stück bei einigen zehn Deckeln zu erwarten (zuzüglich etwaiger Einrichtkosten), in Tausenden
    mit einem Stanzwerkzeug, das einmalig extra kostet, deutlich unter 1 USD. Vor der Bestellung der Platinen mit
    STEP und DXF Angebote einholen.

### Lagen, Vias und Oberfläche

- Sechs Lagen kosten bis 50 Platinen 8 bis 12 mehr pro Bestellung und bei 100 45 mehr (0,45 pro Platine).
  Sie brauchen 7 bis 9 Werktage, vier Lagen 3 bis 6.
- Die Vias kosten nichts extra. Die Option „Min via hole size/diameter“ bleibt bei „0.3mm/(0.4/0.45mm)“:
  Bei Platinen mit Innenlagen ist ein 0,2-mm-Loch kostenlos, wenn das Via 0,45 mm oder breiter ist, und
  das ist das kleinste Via der Platine. „0.2mm/(0.3/0.35mm)“ würde bei 5 Platinen 39 und bei 100 91 mehr
  kosten (die Option, TG155-Material und ein Vierdrahttest).
- ENIG macht bei 5 Platinen 18 des Preises aus und bei 100 45. Die Platine bleibt bei ENIG: OSP schützt
  das Kupfer nur, bis es gelötet wird, und JLCPCB schließt es für Kontaktflächen aus. Die Platine hat
  solche: die vier blanken Masse-Pads für die Metallrückseite des Displays (auf der Seite ohne Bauteile,
  wo die Bestückung sie nicht verzinnen kann) und die 26 Testpunkte, von denen vier das erste Flashen des
  WLAN-Moduls tragen. Unbestückte Platinen mit OSP halten sich außerdem nur drei Monate, und nach dem
  Auspacken etwa eine Woche.
- Die Platine in eine Sechslagenplatine für den MCU (45 x 45 mm: 48,80 für 5, 97,10 für 100) und einen
  Träger aufzuteilen, lohnt sich nicht. Mit einem Vierlagenträger (50,70 und 208,50) kostet das Paar bei
  jeder Menge mehr. Mit einem Zweilagenträger (28,00 und 148,70) kostet es bei 5 Platinen mehr und bei
  100 0,08 weniger pro Leser, vor den Steckverbindern zwischen den Platinen und der zweiten
  Bestückungsbestellung.

### Geprüfte und nicht übernommene Einsparungen

| Änderung                                                                                     | Spart pro Platine                              | Warum nicht                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 16-MB-Flash GD25Q128ESIG (C2758105) statt des Winbond-Bauteils                               | 0,5 bis 0,8                                    | Ein Extended-Bauteil: Die Gebühr frisst die Einsparung unterhalb von etwa zehn Platinen auf. Gleiches Footprint, eine Änderung der LCSC-Nummer                                               |
| DC-Buchse DC-005C-20A (C84007, 24 V, 3 A) statt der PJ-002A                                  | 0,8                                            | Pins 6,65 mm statt 6,0 mm auseinander: Das Footprint braucht breitere Langlöcher                                                                                                             |
| Generischer 40-poliger Displaysteckverbinder statt des Hirose FH12                           | etwa 0,4                                       | Andere Lötlaschen: eine Footprint-Änderung am dichtesten Steckverbinder                                                                                                                      |
| Lesechip der RC522-Familie (FM17580, Si522, MFRC522-Zweitquellen, 0,3 bis 1) statt des PN532 | etwa 5                                         | Nur Funk-Frontends: Die Firmware bräuchte einen neuen Treiber einschließlich ISO 14443-4, das der PN532 selbst ausführt, und die Platine ein neues Anpassnetzwerk                            |
| SRV05-4-P-T7 (C85364, bevorzugtes Bauteil) statt des USBLC6-2SC6                             | 3 pro Bestellung (eine Extended-Zeile weniger) | Gleiches Gehäuse und passt zur Verdrahtung, aber das Bauteil eines anderen Herstellers am einen Steckverbinder, den ein ESD-Test trifft, und sein Winkel in JLCPCBs Bibliothek ist ungeprüft |

### Basic- und Extended-Bauteile

Wo ein Bauteil in JLCPCBs Basic- oder Preferred-Liste ein Äquivalent hat, verwendet das Design dieses (die
TVS-Dioden von USB und PoE, die Verpolschutzdiode des DC-Eingangs, 1 uF / 50 V, die 10 pF der
NFC-Anpassung, die 3,9 k des Empfangsteilers). Die Ausnahmen:

- Die drei Kondensatoren des DC-Eingangs: Das Basic-Bauteil 10 uF / 50 V passt auf ihre Pads, ist dort
  aber das falsche Bauteil ([Designnotizen](hardware/touch-p4/design-notes.md#stromversorgung)).
- Der 499-k-Teilerwiderstand des Kernwandlers, den Espressifs Checkliste verlangt.
- 56 pF, 270 pF und 220 pF von NFC-Filter und -Anpassung, die Dämpfungswiderstände von 1 Ohm und 0,25 W und 6,19 k: Es gibt kein Basic- oder
  Preferred-Bauteil mit diesem Wert (1 Ohm gibt es, ausgelegt für 0,1 W: zu wenig am ungünstigsten Ende). 56 pF, 270 pF und 1 Ohm sind Abstimmwerte, die die ersten Platinen
  ohnehin ändern werden.
- Der Strompfad: eFuse, Ideal-Dioden-Controller und sein MOSFET, Supervisor, die zwei TVS des DC-Eingangs
  (SMBJ28A, SMBJ28CA), der 33-uF-Hybridkondensator und sein 0,33-Ohm-Widerstand im Gehäuse 2512, die drei
  0,1-%-Dünnschichtwiderstände des eFuse-Teilers sowie 1,65 k, 22,1 k und 2,2 nF. Ob für die letzten drei ein Basic-Bauteil existiert,
  wurde nicht geprüft.
- Der LED-Versorgungsschalter TPS2553DBVR und seine zwei 100-uF-Festpolymerkondensatoren; der
  Polymer-Ausgangskondensator des PoE-Moduls. Sein Grenzwiderstand, 91 k (C4147), wurde nicht gegen die Basic-Liste geprüft.
  Kein Polymerkondensator mit 100 uF / 16 V ist bei JLCPCB ein Basic- oder Preferred-Bauteil (November 2026).

## Beschaffungsrisiken

Über die Bauteile unter [Bauteile, die JLCPCB nicht führt](#bauteile-die-jlcpcb-nicht-führt) hinaus:

| Bauteil                                                                                   | Risiko                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PN532 (U501)                                                                              | Das Tokmas-Bauteil (etwa 6 USD) hat Gehäuse und Pinbelegung des NXP-Bauteils, aber sein Datenblatt sagt nichts über die enthaltene Firmware, und es ist mit unserer noch nicht erprobt. Das NXP-Original (etwa 13 USD) passt auf dieselben Pads. JLCPCBs Bibliothek zeichnet die beiden Bauteile um eine Vierteldrehung versetzt: Die Platzierungsdatei korrigiert den Winkel nur für das Tokmas-Bauteil, also nach einer Änderung der Teilenummer `check-footprints` ausführen |
| DP9900M-5V (U102)                                                                         | Der Bestand sinkt schnell. JLCPCB führt keinen Ag9905                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Hybridkondensator EEHZA1H330XP (C120)                                                     | 1495 auf Lager bei JLCPCB (30. November 2026). Alternative Nichicon GYA1H330MCQ1GS (C507620, gleiche Größe, 40 mOhm, 4000 h bei 125 °C, 1158 auf Lager). Kein nasser Elektrolytkondensator ohne Impedanzangabe: Für die Dämpfung muss R120 den Serienwiderstand bestimmen                                                                                                                                                                                                       |
| DC-Buchse PJ-002A (J102), Induktivität CKCSA252012-2.2uH/M (L103, L201, zwei pro Platine) | Etwa tausend auf Lager: genug für eine erste Bestellung, knapp für eine Serie                                                                                                                                                                                                                                                                                                                                                                                                   |
| Polymerkondensator 160AV5K101M0645C (C103, Version lan)                                   | 1841 auf Lager bei JLCPCB (29. November 2026). Alternative APAQ 160AVEA101M0645L20 (C2681191, gleiche Größe, 2000 h statt 5000 h). APAQs Datenblatt erlaubt nur einen Reflow-Durchgang: auf dieser einseitig bestückten Platine kein Problem                                                                                                                                                                                                                                    |
| Induktivität CKCSA4020-6.8uH/M (L102)                                                     | JLCPCBs Bibliothek hat kein Footprint für diese Teilenummer, sodass `check-footprints` sie nicht vergleichen kann. Sie teilt ihr 4 x 4 mm großes Footprint mit L101, hat zwei Pads und keine Polarität. In der Platzierungsvorschau prüfen                                                                                                                                                                                                                                      |

Jede andere Zeile beider Stücklisten hatte mehr als 2000 Stück auf Lager.

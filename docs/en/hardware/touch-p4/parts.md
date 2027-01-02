# Parts and sourcing

<!-- llms-description: Lifecycle, approved alternates, sourcing plan, cost and sourcing risks of the parts on the Touch P4 board. -->

What every IC and module on the board is, whether its maker still makes it, what can replace it, how to
get the parts JLCPCB does not stock, and what the board costs. For whoever orders or changes parts.

The parts lists in `fab/jlcpcb/` carry the same data per line (columns Manufacturer, Description,
Alternate, Lifecycle). The data lives in `scripts/bootstrap/parts_info.py`. Lifecycle, stock and prices
were read in November 2026; check them again before an order.

## Lifecycle of the ICs and modules

The maker's own status where the maker publishes one, otherwise the part status DigiKey shows. "Not
stated" means neither gives one; LCSC's stock is then the only signal. No part has an end-of-life or
last-time-buy notice from its maker.

| Part                                    | Ref                        | Status                                                                                                                                                    | Source                                                                                                        |
| --------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Espressif ESP32-P4NRW32X                | U201                       | Mass Production. The variants without X (NRW32, NRW16) are EOL: order the X                                                                               | [products.espressif.com](https://products.espressif.com/)                                                     |
| Espressif ESP32-C5-MINI-1-N4-V1.2       | U301                       | Mass production: its datasheet is v1.4, an official release, which Espressif issues "for products in mass production" (datasheet, "Datasheet Versioning") | [datasheet](https://documentation.espressif.com/esp32-c5-mini-1_mini-1u_datasheet_en.pdf)                     |
| Winbond W25Q128JVSIQ                    | U203                       | Active                                                                                                                                                    | [DigiKey](https://www.digikey.com/en/products/detail/winbond-electronics/W25Q128JVSIQ/5803943)                |
| IC Plus IP101GRI                        | U401                       | not stated (listed on the maker's site)                                                                                                                   | [icplus.com.tw](https://www.icplus.com.tw/products/1?locale=en)                                               |
| Tokmas PN5321A3HN                       | U501                       | not stated                                                                                                                                                | none found                                                                                                    |
| NXP PN5321A3HN/C106 (alternate of U501) |                            | **Not Recommended for New Designs**; NXP points to the PN7160                                                                                             | [nxp.com](https://www.nxp.com/products/PN5321A3HN)                                                            |
| TI TLV62569DBVR                         | U103, U202, U302           | ACTIVE                                                                                                                                                    | [ti.com](https://www.ti.com/product/TLV62569/part-details/TLV62569DBVR)                                       |
| TI TPS259470ARPWR                       | U105                       | ACTIVE                                                                                                                                                    | [ti.com](https://www.ti.com/product/TPS25947/part-details/TPS259470ARPWR)                                     |
| TI LM74700QDBVRQ1                       | U106, U107                 | ACTIVE                                                                                                                                                    | [ti.com](https://www.ti.com/product/LM74700-Q1/part-details/LM74700QDBVRQ1)                                   |
| TI TLV803SDBZR                          | U204                       | ACTIVE                                                                                                                                                    | [ti.com](https://www.ti.com/product/TLV803)                                                                   |
| Diodes AP63205WU-7                      | U104                       | Active                                                                                                                                                    | [DigiKey](https://www.digikey.com/en/products/result?keywords=AP63205WU-7)                                    |
| Diodes AP3032KTR-G1                     | U601                       | Active                                                                                                                                                    | [DigiKey](https://www.digikey.com/en/products/result?keywords=AP3032KTR-G1)                                   |
| TI TCA9554PWR                           | U602                       | ACTIVE                                                                                                                                                    | [ti.com](https://www.ti.com/product/TCA9554/part-details/TCA9554PWR)                                          |
| TI SN74LV1T125DBVR                      | U701                       | ACTIVE                                                                                                                                                    | [ti.com](https://www.ti.com/product/SN74LV1T125/part-details/SN74LV1T125DBVR)                                 |
| TI TPS2553DBVR                          | U705                       | ACTIVE                                                                                                                                                    | [ti.com](https://www.ti.com/product/TPS2553/part-details/TPS2553DBVR)                                         |
| ST LIS2DH12TR                           | U702                       | Active                                                                                                                                                    | [DigiKey](https://www.digikey.com/en/products/result?keywords=LIS2DH12TR)                                     |
| TI DRV5032FADBZR                        | U703                       | ACTIVE                                                                                                                                                    | [ti.com](https://www.ti.com/product/DRV5032/part-details/DRV5032FADBZR)                                       |
| Vishay VCNL4040M3OE                     | U704                       | Active. The -H3 suffix is obsolete: do not order it                                                                                                       | [DigiKey](https://www.digikey.com/en/products/detail/vishay-semiconductor-opto-division/VCNL4040M3OE/5171283) |
| ST USBLC6-2SC6                          | U101, U603, U604           | Active                                                                                                                                                    | [DigiKey](https://www.digikey.com/en/products/detail/stmicroelectronics/USBLC6-2SC6/1040559)                  |
| SDAPO DP9900M-5V                        | U102                       | not stated (listed as a current product)                                                                                                                  | [sdapo.com](https://www.sdapo.com/show/102.html)                                                              |
| Silvertel Ag9905M (alternate of U102)   |                            | not marked NRND; filed under "Extended Range"                                                                                                             | [silvertel.com](https://silvertel.com/Ag9900/)                                                                |
| AOS AO3400A                             | Q701                       | Full Production                                                                                                                                           | [aosmd.com](https://aosmd.com/products/mosfets/low-voltage-mosfets-12v-30v/ao3400a)                           |
| Infineon IRLML0030TRPBF                 | Q101, Q102                 | Active                                                                                                                                                    | [DigiKey](https://www.digikey.com/en/products/result?keywords=IRLML0030TRPBF)                                 |
| HanRun HY931147C                        | J401                       | not stated                                                                                                                                                | none found                                                                                                    |
| Hirose FH12-40S-0.5SH(55)               | J601                       | Active                                                                                                                                                    | [DigiKey](https://www.digikey.com/en/products/result?keywords=FH12-40S-0.5SH%2855%29)                         |
| HRO TYPE-C-31-M-12                      | J101                       | not stated                                                                                                                                                | none found                                                                                                    |
| Same Sky (CUI) PJ-002A                  | J102                       | Active                                                                                                                                                    | [DigiKey](https://www.digikey.com/en/products/detail/same-sky-formerly-cui-devices/PJ-002A/96962)             |
| WAGO 250-202                            | J103                       | Active                                                                                                                                                    | [DigiKey](https://www.digikey.com/en/products/detail/wago-corporation/250-202/15573398)                       |
| OPSCO SK6812MINI-E                      | D701 to D708, D710 to D717 | not stated                                                                                                                                                | none found                                                                                                    |
| Huaneng MLT-8530                        | BZ701                      | not stated                                                                                                                                                | none found                                                                                                    |

## Approved alternates

An alternate is listed when its maker's pin table and package match the fitted part. "No stock" means
none at LCSC or JLCPCB in November 2026.

| Fitted                                         | Alternate                              | Note                                                                                                                                                                                                                                                           |
| ---------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Winbond W25Q128JVSIQ (C97521)                  | GigaDevice GD25Q128ESIGR (C2928891)    | Same SOP-8 208 mil pin table; ESP-IDF enables its quad mode                                                                                                                                                                                                    |
| IC Plus IP101GRI (C703537)                     | the same part, LCSC C910373            | Not the IP101GRR, which is the commercial-temperature part                                                                                                                                                                                                     |
| Tokmas PN5321A3HN (C53457895)                  | NXP PN5321A3HN/C106 (C28925)           | Mutual alternates: Tokmas copies NXP's pin table. Check the firmware version and the antenna tuning on the first board                                                                                                                                         |
| TI TLV62569DBVR (C141836)                      | SGMICRO SGM61020XN5G/TR (C5153643)     | For U103 and U302 only. Same SOT-23-5 pins, 0.6 V reference, 2 A: the divider stays. The core converter U202 must stay the TLV62569 ([design notes](hardware/touch-p4/design-notes.md#power))                                                                  |
| TI LM74700QDBVRQ1 (C2941042)                   | Maxinmicro MX74700T (C22468156)        | Same pins; 300 uA instead of 80 uA, not automotive-qualified                                                                                                                                                                                                   |
| TI TLV803SDBZR (C132016)                       | 3PEAK TPV803S-3STR (C2842356)          | Same pins; resets at 2.85 to 3.00 V, holds the reset 140 to 280 ms                                                                                                                                                                                             |
| Infineon IRLML0030TRPBF (C67272)               | Diodes DMN3023L-7 (C443825)            | Same SOT-23 pins; 25 mOhm at 10 V, +-20 V gate                                                                                                                                                                                                                 |
| Littelfuse SMBJ28CA (C151259)                  | MDD SMBJ28CA (C115825)                 | Same ratings                                                                                                                                                                                                                                                   |
| R+O SS310 (C7420364)                           | MDD SS310 (C15874)                     | 100 V 3 A, 0.85 V at 3 A; junction rated 125 C instead of 150 C                                                                                                                                                                                                |
| YAGEO RT0603BRD07330KL, 330 k 0.1 % (C861327)  | Uniroyal TC0325B3303T5F (C2989388)     | Same ratings                                                                                                                                                                                                                                                   |
| YAGEO RT0402BRD0729K4L, 29.4 k 0.1 % (C852690) | Panasonic ERA-2AEB2942X (C2074881)     | Same ratings; no stock. FH TD03G2942BT (C667085) has the value and tolerance but is 0603                                                                                                                                                                       |
| YAGEO RT0402BRD0797K6L, 97.6 k 0.1 % (C852964) | Viking ARG02BTC9762 (C2686423)         | Same ratings                                                                                                                                                                                                                                                   |
| Diodes AP63205WU-7 (C2071056)                  | SCT SCT2325TVBR (C509064)              | Same pins, fixed 5 V; SCT's examples use 6.8 to 10 uH                                                                                                                                                                                                          |
| Diodes AP3032KTR-G1 (C264086)                  | MSKSEMI MSAP3032KTR-G1 (C49208388)     | Same pins and 0.2 V feedback; 1.2 MHz, PWM dimming 20 kHz to 1 MHz                                                                                                                                                                                             |
| TI TCA9554PWR (C477924)                        | NXP PCA9554PW,118 (C17230)             | Same address range 0x20 to 0x27; not the PCA9554A                                                                                                                                                                                                              |
| TI SN74LV1T125DBVR (C473338)                   | I-core AiP74LV1T125GB235.TR (C5354320) | Same pins and input thresholds                                                                                                                                                                                                                                 |
| TI DRV5032FADBZR (C140921)                     | TI DRV5032FBDBZR (C2655033)            | Same pins, samples at 5 Hz instead of 20 Hz; low stock                                                                                                                                                                                                         |
| ST USBLC6-2SC6 (C7519)                         | ST USBLC6-2SC6Y (C2969755)             | Automotive grade, same pins                                                                                                                                                                                                                                    |
| AOS AO3400A (C20917)                           | UMW AO3400A (C347475)                  | Same SOT-23 pins and ratings                                                                                                                                                                                                                                   |
| HRO TYPE-C-31-M-12 (C165948)                   | HRO TYPE-C-31-M-12A (C5337088)         | Identical drawing and land pattern                                                                                                                                                                                                                             |
| CUI PJ-002A (C3096082)                         | Same Sky PJ-002AH (C2961147)           | Identical drawing and land pattern                                                                                                                                                                                                                             |
| OPSCO SK6812MINI-E (C5149201)                  | OPSCO SK6812MINI-EA (C5378731)         | Same datasheet apart from the part number                                                                                                                                                                                                                      |
| Huaneng MLT-8530 (C94599)                      | XHXDZ SMD8530-16 ohm (C49246948)       | 16 ohm, 2.7 kHz, same size; check which pad is +                                                                                                                                                                                                               |
| ESP32-C5-MINI-1-N4-V1.2 (C54951860)            | ESP32-C5-MINI-1-N4 (C50346179)         | The same module listed without the revision suffix; no stock. The ESP32-C5-MINI-1-N8R2 has the same pins and land pattern (8 MB flash, 2 MB PSRAM on IO15, which is open here) but is not at JLCPCB or LCSC                                                    |
| ESP32-P4NRW32X (C54540373)                     | ESP32-P4NRW16X (JLCPCB C55820335)      | 16 MB PSRAM: the firmware must fit; no stock                                                                                                                                                                                                                   |
| SDAPO DP9900M-5V (C5380106)                    | Silvertel Ag9905M                      | Same pin table and pin positions (SDAPO datasheet section 4.1, Silvertel Ag9900 fig. 3). Only the Ag9905-M and Ag9905-MT fit; the -MTB and -LPB have five pins in another order. Check its seated height against the case, which leaves 13.9 mm. Not at JLCPCB |

No alternate was found for:

- the IP101GRI from another maker;
- the LIS2DH12TR: the SC7A20H looks similar but has another pin order and would put VDD on a ground pad;
  ST's IIS2DHTR fits but had one piece in stock. ST's LIS2DE12TR (C155639) fits the board unchanged (same
  LGA-12 pins, I2C address and WHO_AM_I 0x33) but gives 8-bit data only (OUT_X_H, OUT_Y_H, OUT_Z_H;
  15.6 mg per digit at ±2 g), enough for tamper detection. It had one piece in stock in November 2026
  and 126 in December 2026, when the LIS2DH12TR ran out at JLCPCB and LCSC;
- the VCNL4040, the HY931147C (its PoE bridges are unusual), the FH12-40S (no identical land pattern)
  and the WAGO 250-202;
- the eFuse TPS259470A: TI's TPS259470LRPWR has the same pins but latches off after a fault, and had no
  stock;
- the LED supply switch TPS2553DBVR: TI's TPS2553DBVR-1 (C111738) has the same pins but latches off after a
  fault, so the ring would stay dark until the next power cycle.

The parts lists name an alternate for the other small discretes (diodes, ferrites, crystals, fuses,
inductors, electrolytic capacitors). Plain resistors and capacitors take any part of the same value,
rating and package.

## Parts JLCPCB does not stock

- **ESP32-P4NRW32X (U201)**: none at JLCPCB or LCSC; Espressif is the only maker. Order through JLCPCB's
  global sourcing (it buys from Espressif's distributors and holds the parts for the order) or send a
  consignment. JLCPCB may also offer it as a pre-order on the part page: you pay an
  estimate, JLCPCB sets the final price within 48 hours and refunds or bills the difference, and from then on the
  pre-order cannot be cancelled. In December 2026, JLCPCB's supplier quoted 40 working days for a pre-order
  and JLCPCB asked by email to confirm that delivery time (answering no cancels the pre-order with a refund).
  The parts then arrived after two and a half weeks, so the quote is an upper bound, but plan with it. Distributors were no faster then: DigiKey had none and expected stock in May
  2027 (23 weeks factory lead time), and Mouser did not list it. Only brokers showed stock; their chips can be
  fake or relabelled, so buy there only with a traceable date code and silicon revision. JLCPCB does not mix a
  pre-order and your own consigned parts for the same part number in one assembly order. The assembly order can only be submitted once the parts are in your JLCPCB parts
  library, so order them first. Order 10 % more than the boards plus 5 for rework, and keep the
  spares. The order must say NRW32X (silicon v3.x): the variants without X are end of life.
- **ESP32-C5-MINI-1-N4-V1.2 (U301)**: a few hundred in stock, the only stocked C5 module with a PCB
  antenna (no ESP32-C5-WROOM-1 of any variant was stocked). Its alternates have no stock. Buy the
  modules for the planned production with the first order, or order them in through global sourcing. The stock
  shown can be reserved by other customers: if the part page offers only a pre-order, pre-order it like the
  ESP32-P4.
- **DP9900M-5V (U102, Ethernet version only)**: a few dozen in stock, falling. Reserve them with the
  order, or source the Silvertel Ag9905M (or -MT) through a distributor and check its fit first.
- **PN532 (U501)**: the Tokmas part and the NXP original both fit, each with a few hundred in stock at
  most. NXP lists the PN532 as not recommended for new designs. Buy enough for the planned production
  with the first order. For revision B, plan a current reader IC (NXP PN7160 or ST ST25R3916); that
  needs a new firmware driver (the firmware talks the PN532 protocol) and a new matching network.
  Tokmas publishes only a copy of NXP's short datasheet, and no reports of its part running the usual PN532
  drivers were found: the first board shows whether it works. If it does not, U501 can be swapped for an NXP
  part with hot air. It is a QFN-40 (6 x 6 mm, 0.5 mm pitch) with a centre pad on a six-layer board: preheat
  from below, cover the neighbours with kapton (C509 sits 0.12 mm away, the crystal Y501 within 1 mm) and expect
  15 to 20 minutes per board. Chips for that: the NXP part as a JLCPCB pre-order (C28925), or taken off the
  common red PN532 modules, whose chips have run the standard PN532 drivers for years.
- **Shield lid SHL801** (not assembled by JLCPCB): made to the drawing in `fab/shield/` (0.2 mm tin-plated
  steel, tinplate or nickel silver; STEP, flat DXF and bend table) by a shield-can or sheet metal maker that works
  0.2 mm stock. Phosphor bronze C5191, 0.2 mm, also fits the clips and needs no plating; online services often
  list it but not tinplate. They quote the lid as sheet metal fabrication (cut and bent), not CNC machining. They
  need the STEP and pair a 2D drawing with it only by file name: upload the flat DXF renamed to
  `attractap-touch-p4-shield-lid.dxf`. Expect a quote by hand rather than an instant price. Pressed into the clips by hand after test. For the first boards, without such a maker:
  `fab/shield/shield-blanks-2x5.zip` is a JLCPCB stencil (0.2 mm stainless, 92.8 x 171.2 mm) whose apertures are ten
  flat blanks, each held by four 0.5 mm tabs (`scripts/shield_stencil.py`). Order note: apertures 1:1, no
  adjustment. Break the blanks out and bend them by hand along the relief notches; the hard stencil steel may crack
  at the bend, so bend one first.
- **Display panel** (not assembled by JLCPCB): a commodity part without a guaranteed part number. Agree
  on a fixed type with the supplier and check every batch against the drawing
  ([design notes](hardware/touch-p4/design-notes.md#display-mounting-and-flex)).

The 3.3 V converters U103 and U302 are the same TLV62569 as the core converter U202: one parts line,
deep stock, with the SGM61020 as second source for U103 and U302.

## Cost

### JLCPCB quote

The quote from JLCPCB's order flow on 26 November 2026, for the lan version (all parts) with the committed
upload package: Gerbers, `bom-lan.csv`, `cpl-lan.csv`. Board options as in
[Ordering at JLCPCB](hardware/touch-p4/development.md#ordering-at-jlcpcb), Standard PCBA on the top side,
edge rails added by JLCPCB, slowest build time. In USD, converted from JLCPCB's EUR prices at its own rate
(1 USD = 0.9102 EUR). Without shipping, VAT and customs, and without the display panel, which JLCPCB does
not fit.

| Boards | PCB     | Parts    | Assembly fees | Parts JLCPCB lacks | Total    | Per board |
| ------ | ------- | -------- | ------------- | ------------------ | -------- | --------- |
| 5      | 94.23   | 219.47   | 190.10        | 31.04              | 534.84   | 106.97    |
| 10     | 104.74  | 380.18   | 207.06        | 54.07              | 746.04   | 74.60     |
| 100    | 309.53  | 2984.22  | 366.93        | 450.99             | 4111.67  | 41.12     |
| 1000   | 2134.73 | 13785.11 | 1291.94       | 16966.66           | 34178.43 | 34.18     |

- **PCB:** includes the engineering fee (33.00), impedance control (33.08), ENIG and the production-file
  confirmation, from 100 boards also testing and film.
- **Assembly fees:** setup (25.75) and stencil (8.27) once per order, feeder loading for the extended
  parts (132.33 per order), placement, hand soldering of the through-hole parts (J102, J103, J401), manual
  assembly, X-ray inspection and packaging.
- **Parts JLCPCB lacks:** JLCPCB's quote leaves these unplaced; they are priced here and have to be bought
  into JLCPCB's parts stock before the assembly order, so price and lead time may still change.
  - The ESP32-P4 (U201) is out of stock at JLCPCB and LCSC at every quantity. LCSC's price breaks:
    6.21 (1), 5.41 (10), 4.51 (100); JLCPCB lists 4.47 at 1000.
  - At 1000 boards six more lines are short, priced at JLCPCB's list: PoE module U102 (837 short, 4.50
    each), PN532 U501 (877, 3.72), ESP32-C5 module U301 (386, 3.16), DC jack J102 (85, 0.57), LIS2DH12
    U702 (181, 0.49), inductors L103 and L201 (926, 0.02).
- The largest lines at 1000 boards are the PoE module (4.50), the ESP32-P4 (4.47), the PN532 (3.72) and
  the ESP32-C5 module (3.16).
- At 1000 boards JLCPCB suggests a 2 x 1 panel (182 x 145.5 mm, 500 panels) to lower the assembly cost.
  Not quoted.
- The wifi version leaves out the Ethernet and PoE parts; the PoE module alone is 4.50 per board.
- **After this quote** the LED ring for the tap tile added eight SK6812MINI-E (D710 to D717) and eight 100 nF
  capacitors (C716 to C723) of part numbers the board already has: no new parts line and no feeder fee. At
  LCSC's prices for the LED (0.093 each from 5, 0.048 from 2000, November 2026) and JLCPCB's placement per joint,
  that is about 0.8 USD per board at 5 to 10 boards and 0.4 at 1000, to be confirmed by the next quote.
- **Also after this quote** the LED supply switch: TPS2553DBVR (U705, C55266, LCSC 0.20 each from 5, 0.11 from
  3000, November 2026), two 100 uF electrolytics (C725, C726) of the part the PoE module's output already uses, a
  100 nF and a 91 k (R708, UNI-ROYAL 0402WGF9102TCE, C4147). New lines: the switch (extended: about 3.30 more feeder
  fee per order), the 91 k (whether JLCPCB counts it as a basic part is not checked; if not, another 3.30 per order),
  and on the wifi version the electrolytic, which was a lan-only line. About 1.0 USD per board at 5 boards, 0.6 at
  10, 0.2 at 1000 (the second electrolytic and the 91 k line added about 0.1 at 5 boards), to be confirmed by the
  next quote.
- **Also after this quote** the carrier filter in the LED data line where it crosses the gap round the NFC loop: a
  2.2 k (R709) and a 39 pF (C727), part numbers the board already has: no new line, two placements. The NFC matching no longer
  uses 39 pF (December 2026), so C727 keeps that line alone.
- **Outside review, 29 November 2026** (JLCPCB's live prices and stock that day, extended parts all):

  | Change                                                              | Part                                                      | Price at 1 / 1000                         | Stock      | Lines           |
  | ------------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------- | ---------- | --------------- |
  | USB fuse F101 removed                                               | Bourns MF-MSMF200L-2 (C89650)                             | -0.052 / -0.032                           |            | -1              |
  | C725, C726 solid polymer instead of the FOSAN electrolytic          | DMBJ JBLM2101M016C058RTM (C19270701)                      | 0.154 / 0.096 each (was 0.037 / 0.024)    | 3336       | new line        |
  | C103 (lan) solid polymer instead of the same electrolytic           | APAQ 160AV5K101M0645C (C54864097)                         | 0.160 / 0.093 at 1500 (was 0.037 / 0.024) | 1841       | new line (lan)  |
  | FOSAN FVH016ADA101M0654 no longer used                              | (C7469977)                                                |                                           |            | -1              |
  | C122 100 nF / 50 V at the DC converter                              | Samsung CL05B104KB54PNC (C307331), the ideal diodes' part | 0.008 / 0.006                             | 20 million | none            |
  | C120 hybrid instead of the Nichicon electrolytic (30 November 2026) | Panasonic EEHZA1H330XP (C178637)                          | 0.571 / 0.287 (was 0.173 / 0.093)         | 1495       | replaces a line |
  | R120 damping resistor (30 November 2026)                            | UNI-ROYAL 25121WF330LT4E (C25468)                         | 0.037 / 0.023                             | 30845      | new line        |

  Per board +0.63 USD (wifi) and +0.75 (lan) at 5 boards, +0.34 and +0.41 at 1000 (C120 and R120 alone: +0.44 and
  +0.22). The wifi version has as many extended lines as before, the lan version one more (about 3 USD feeder fee
  per order).

- **Shield over the MCU** (second outside review, point 1, December 2026; [design
  notes](hardware/touch-p4/design-notes.md#shield-over-the-mcu)):
  - Nine clips ICT ICSRC6508SFR (C238199), an extended part, 1,018,797 in stock at JLCPCB on 3 December 2026 at
    0.0217 each up to 199, 0.0205 from 200, 0.0173 from 10,000. Nine per board: 0.20 USD at 5 boards, 0.18 at
    1000, plus JLCPCB's placement per joint. One new line: about 3.30 USD feeder fee per order (0.66 per board at 5
    boards, nothing worth counting at 1000). Quoted from JLCPCB's parts list, not yet from an order quote.
  - The lid (SHL801) is not a JLCPCB part: a bent part made to `fab/shield/`, fitted by hand. **Estimate, not a
    quote:** JLCCNC's sheet metal service starts at 0.5 mm, too thick for the clips' 0.2 mm wall, so it cannot be
    quoted there. Photo-etched and formed by a shield-can maker, expect a few USD each for tens of lids (plus any
    set-up charge), well under 1 USD each in thousands with a stamping tool, which costs extra once. Ask for quotes
    with the STEP and DXF before ordering boards.

### Layers, vias and finish

- Six layers cost 8 to 12 more per order up to 50 boards and 45 more on 100 (0.45 per board). They take 7
  to 9 working days, four layers 3 to 6.
- Vias cost nothing extra. The option "Min via hole size/diameter" stays at "0.3mm/(0.4/0.45mm)": on
  boards with inner layers a 0.2 mm hole is free when the via is 0.45 mm or wider, which is the board's
  smallest via. "0.2mm/(0.3/0.35mm)" would add 39 on 5 boards and 91 on 100 (the option, TG155 material
  and a four-wire test).
- ENIG is 18 of the price on 5 boards and 45 on 100. The board stays with ENIG: OSP protects copper only
  until it is soldered, and JLCPCB excludes it for contact areas. The board has them: the four bare ground
  pads for the display's metal back (on the side without parts, which assembly cannot tin) and the 26 test
  points, four of which carry the Wi-Fi module's first flash. Bare OSP boards also keep for three months
  only, and about a week once unpacked.
- Splitting the board into a six-layer MCU board (45 x 45 mm: 48.80 for 5, 97.10 for 100) and a carrier
  does not pay. With a four-layer carrier (50.70 and 208.50) the pair costs more at every quantity. With a
  two-layer carrier (28.00 and 148.70) it costs more on 5 boards and 0.08 less per reader on 100, before
  the board-to-board connectors and the second assembly order.

### Savings considered and not taken

| Change                                                                                      | Saves per board                      | Why not                                                                                                                                              |
| ------------------------------------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 16 MB flash GD25Q128ESIG (C2758105) instead of the Winbond part                             | 0.5 to 0.8                           | An extended part: the fee eats the saving below about ten boards. Same footprint, a change of the LCSC number                                        |
| DC jack DC-005C-20A (C84007, 24 V, 3 A) instead of the PJ-002A                              | 0.8                                  | Pins 6.65 mm apart instead of 6.0 mm: the footprint needs wider slots                                                                                |
| Generic 40-pin display connector instead of the Hirose FH12                                 | about 0.4                            | Different solder tabs: a footprint change at the densest connector                                                                                   |
| RC522-family reader (FM17580, Si522, MFRC522 second sources, 0.3 to 1) instead of the PN532 | about 5                              | Radio front ends only: the firmware would need a new driver including ISO 14443-4, which the PN532 runs itself, and the board a new matching network |
| SRV05-4-P-T7 (C85364, preferred part) instead of the USBLC6-2SC6                            | 3 per order (one extended line less) | Same package and fits the wiring, but another maker's part at the one connector an ESD test hits, and its angle in JLCPCB's library is unchecked     |

### Basic and extended parts

Where a part has an equivalent in JLCPCB's basic or preferred list, the design uses it (the TVS diodes of
USB and PoE, the DC input's reverse-polarity diode, 1 uF / 50 V, the NFC matching's 10 pF, the receive
divider's 3.9 k). The exceptions:

- The three capacitors of the DC input: the basic 10 uF / 50 V part fits their pads but is the wrong part
  there ([design notes](hardware/touch-p4/design-notes.md#power)).
- The core converter's 499 k divider resistor, which Espressif's checklist demands.
- 56 pF, 270 pF and 220 pF of the NFC filter and matching, the 1 ohm 0.25 W damping resistors and 6.19 k: no basic
  or preferred part of that value exists (1 ohm does, rated 0.1 W: too little at the worst end). 56 pF, 270 pF and
  1 ohm are tuning values the first boards will change anyway.
- The power path: eFuse, ideal-diode controller and its MOSFET, supervisor, the two TVS of the DC input
  (SMBJ28A, SMBJ28CA), the 33 uF hybrid capacitor and its 0.33 ohm 2512 resistor, the eFuse divider's three 0.1 %
  thin-film resistors, and 1.65 k, 22.1 k and 2.2 nF. Whether a basic part exists for the last three has not
  been checked.
- The LED supply switch TPS2553DBVR and its two 100 uF solid polymer capacitors; the PoE module's polymer output
  capacitor. Its limit resistor, 91 k (C4147), was not checked against the basic list. No polymer capacitor of
  100 uF / 16 V is a basic or preferred part at JLCPCB (November 2026).

## Sourcing risks

Beyond the parts in [Parts JLCPCB does not stock](#parts-jlcpcb-does-not-stock):

| Part                                                                             | Risk                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PN532 (U501)                                                                     | The Tokmas part (about 6 USD) has the NXP part's package and pinout, but its datasheet says nothing about the firmware inside, and it is not yet proven with ours. The NXP original (about 13 USD) fits the same pads. JLCPCB's library draws the two parts a quarter turn apart: the placement file corrects the angle for the Tokmas part only, so run `check-footprints` after changing the part number |
| DP9900M-5V (U102)                                                                | Stock falls quickly. JLCPCB lists no Ag9905                                                                                                                                                                                                                                                                                                                                                                |
| Hybrid capacitor EEHZA1H330XP (C120)                                             | 1495 in stock at JLCPCB (30 November 2026). Alternate Nichicon GYA1H330MCQ1GS (C507620, same size, 40 mOhm, 4000 h at 125 °C, 1158 in stock). Not a wet electrolytic without an impedance rating: the damping needs R120 to dominate the series resistance                                                                                                                                                 |
| DC jack PJ-002A (J102), inductor CKCSA252012-2.2uH/M (L103, L201, two per board) | About a thousand in stock: enough for a first order, low for a series                                                                                                                                                                                                                                                                                                                                      |
| Polymer capacitor 160AV5K101M0645C (C103, lan version)                           | 1841 in stock at JLCPCB (29 November 2026). Alternate APAQ 160AVEA101M0645L20 (C2681191, same size, 2000 h instead of 5000 h). APAQ's sheet allows one reflow only: fine on this one-sided board                                                                                                                                                                                                           |
| Inductor CKCSA4020-6.8uH/M (L102)                                                | JLCPCB's library has no footprint for this part number, so `check-footprints` cannot compare it. It shares its 4 x 4 mm footprint with L101, has two pads and no polarity. Check it in the placement preview                                                                                                                                                                                               |

Every other line of both parts lists had more than 2000 pieces in stock.

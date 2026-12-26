"""Parts-list data of every part that is not a plain resistor or capacitor, by LCSC number: manufacturer,
full description, lifecycle and an approved alternate. design.py puts them on the parts; the parts lists
in fab/jlcpcb/ and the parts page of the documentation show them.

Manufacturer and part number are LCSC's (EasyEDA part data). Lifecycle is the maker's own status where
the maker publishes one, else the part status a distributor shows (DigiKey), with the date it was read;
"not stated" where neither gives one. An alternate is listed only when its maker's pin table and package
match the fitted part (a datasheet statement or the two pin tables compared); "none" where no such part
was found. The sources are on the parts page (docs/en/hardware/touch-p4/parts.md).
"""

# lifecycle sources (read on 25 November 2026)
ESPRESSIF = 'Mass Production (products.espressif.com)'
# a datasheet of version 1.0 or later is "publicly released for products in mass production" (Espressif's
# datasheet versioning table); the ESP32-C5-MINI-1's is v1.4 of 14 September 2026
ESPRESSIF_DS = 'Mass production (datasheet v1.4, official release)'
TI = 'ACTIVE (ti.com)'
DIGIKEY = 'Active (DigiKey part status)'
NOT_STATED = 'not stated by the maker'
# discretes with no part-specific alternate: another maker's part of the same value, rating and package
EQUIVALENT = 'equivalent part of the same value, rating and package'

# LCSC -> (manufacturer, description, lifecycle, alternate). Lifecycle is given for ICs and modules.
PARTS = {
    'C54540373': ('Espressif', 'MCU ESP32-P4, dual-core RISC-V 400 MHz, 32 MB PSRAM in package, chip revision '
                  'v3.x, QFN-104 10 x 10 mm', ESPRESSIF,
                  'Espressif ESP32-P4NRW16X (JLCPCB C55820335): 16 MB PSRAM, firmware must fit; no stock'),
    'C54951860': ('Espressif', 'Wi-Fi 6 (2.4 and 5 GHz) / BLE 5 / 802.15.4 module ESP32-C5, PCB antenna, 4 MB '
                  'flash, chip revision v1.2, -40 to 85 C, 15.4 x 21.3 mm', ESPRESSIF_DS,
                  'Espressif ESP32-C5-MINI-1-N4 (C50346179): the same module listed without the revision suffix; '
                  'no stock. ESP32-C5-MINI-1-N8R2: same pins and land pattern, 8 MB flash, 2 MB PSRAM on IO15 '
                  '(open here); not at JLCPCB'),
    'C97521': ('Winbond', '128 Mbit QSPI NOR flash, SOIC-8 208 mil', DIGIKEY,
               'GigaDevice GD25Q128ESIGR (C2928891)'),
    'C703537': ('IC Plus', '10/100 Ethernet PHY, RMII, -40 to 85 C, QFN-32 4 x 4 mm', NOT_STATED,
                'the same part, LCSC C910373'),
    'C53457895': ('Tokmas', 'NFC reader IC, pin-compatible with NXP PN532, QFN-40 6 x 6 mm', NOT_STATED,
                  'NXP PN5321A3HN/C106 (C28925): NRND at NXP'),
    'C141836': ('Texas Instruments', '2 A synchronous buck, 2.5 to 5.5 V in, 0.6 V reference, SOT-23-5', TI,
                'SGMICRO SGM61020XN5G/TR (C5153643)'),
    'C2941042': ('Texas Instruments', 'Ideal diode controller for an N-channel MOSFET, 3.2 to 65 V, 80 uA, '
                 'AEC-Q100, SOT-23-6', TI,
                 'Maxinmicro MX74700T (C22468156): same pins, 300 uA, not automotive-qualified'),
    'C3662799': ('Texas Instruments', 'eFuse 2.7 to 23 V 5.5 A, 28 mOhm, true reverse current blocking, adjustable '
                 'UVLO and OVLO, VQFN-10 2 x 2 mm', TI,
                 'none stocked (TPS259470LRPWR, latch-off, has the same pins: no stock)'),
    'C55266': ('Texas Instruments', 'Current-limited power switch 2.5 to 6.5 V, 85 mOhm, limit 75 mA to 1.7 A set '
               'by a resistor, constant current, enable active high, SOT-23-6', TI,
               'none (TPS2553DBVR-1, C111738, has the same pins but latches off)'),
    'C132016': ('Texas Instruments', 'Voltage supervisor 2.93 V, 200 ms, open-drain active-low reset, SOT-23', TI,
                '3PEAK TPV803S-3STR (C2842356): 2.85 to 3.00 V, 140 to 280 ms'),
    'C67272': ('Infineon', 'N-channel MOSFET 30 V 5.3 A, 27 mOhm at 10 V, 40 mOhm at 4.5 V, +-20 V gate, SOT-23',
               DIGIKEY, 'Diodes DMN3023L-7 (C443825): 25 mOhm at 10 V, +-20 V gate, same pins'),
    'C2071056': ('Diodes Inc.', '5 V 2 A synchronous buck, 3.8 to 32 V in, TSOT-26', DIGIKEY,
                 'SCT SCT2325TVBR (C509064): fixed 5 V, check the inductor value'),
    'C264086': ('Diodes Inc.', 'White LED boost driver, 1 MHz, overvoltage protection, SOT-23-6', DIGIKEY,
                'MSKSEMI MSAP3032KTR-G1 (C49208388): 1.2 MHz, PWM dimming 20 kHz to 1 MHz'),
    'C477924': ('Texas Instruments', '8-bit I2C IO expander, address 0x20 to 0x27, TSSOP-16', TI,
                'NXP PCA9554PW,118 (C17230); not the PCA9554A'),
    'C473338': ('Texas Instruments', 'Single bus buffer, 3-state, 1.6 to 5.5 V, level-shifting inputs, SOT-23-5',
                TI, 'I-core AiP74LV1T125GB235.TR (C5354320)'),
    'C110926': ('STMicroelectronics', '3-axis accelerometer, I2C/SPI, 12-bit, LGA-12 2 x 2 mm', DIGIKEY,
                'none stocked found (STMicroelectronics IIS2DHTR, C2655071: 1 piece)'),
    'C238199': ('ICT (Innochips Technology)', 'RFI shield clip for a 0.2 mm shield wall, 6.5 x 0.8 mm, 1.21 mm high, '
                'SUS301 tin-plated, SMD', '',
                'ICT ICSRC6508-015SFR (C238200) or ICSRC6508-030SFR (C2836609): same land pattern and wall'),
    'C140921': ('Texas Instruments', 'Omnipolar Hall switch, 4.8 mT, push-pull, 20 Hz, SOT-23', TI,
                'Texas Instruments DRV5032FBDBZR (C2655033): samples at 5 Hz'),
    'C142526': ('Vishay', 'Proximity and ambient light sensor, I2C, 0x60', DIGIKEY + ' (not the -H3 suffix)',
                'none'),
    'C7519': ('STMicroelectronics', 'ESD protection, two USB lines and VBUS, SOT-23-6', DIGIKEY,
              'STMicroelectronics USBLC6-2SC6Y (C2969755)'),
    'C5380106': ('SDAPO', 'Isolated IEEE 802.3af powered-device module, 5 V 9 W, 1500 V isolation',
                 NOT_STATED + ' (listed as current on sdapo.com)',
                 'Silvertel Ag9905M: same pin table; footprint identity not proven; no stock'),
    'C20917': ('Alpha & Omega', 'N-channel MOSFET 30 V 5.7 A, SOT-23', 'Full Production (aosmd.com)',
               'UMW AO3400A (C347475)'),
    'C165948': ('Korean Hroparts Elec (HRO)', 'USB-C receptacle, USB 2.0, 16 pins, SMD with shell pins',
                NOT_STATED, 'HRO TYPE-C-31-M-12A (C5337088)'),
    'C3096082': ('Same Sky (CUI Devices)', 'DC power jack 5.5 x 2.1 mm, through hole, 24 V', DIGIKEY,
                 'Same Sky PJ-002AH (C2961147)'),
    'C2765061': ('WAGO', 'PCB terminal block, push-button, 2 poles, 3.5 mm, wires 0.2 to 1.5 mm2', DIGIKEY,
                 'WAGO 2601-3102 lever terminal (C20252913) in the same holes'),
    'C91754': ('HanRun', 'RJ45 jack, 10/100 magnetics, PoE rectifier bridges, two LEDs, through hole',
               NOT_STATED, 'none'),
    'C202114': ('Hirose', 'FPC connector, 40 pins, 0.5 mm, bottom contact, flip lock', DIGIKEY,
                'none with the same land pattern'),
    'C5149201': ('OPSCO', 'RGB LED with integrated driver, reverse mount, 3.2 x 2.8 mm', NOT_STATED,
                 'OPSCO SK6812MINI-EA (C5378731)'),
    'C94599': ('Huaneng', 'Magnetic buzzer 2.7 kHz, 16 ohm, 8.5 x 8.5 mm, SMD', NOT_STATED,
               'XHXDZ SMD8530-16 ohm (C49246948): check which pad is +'),
    'C318884': ('XKB Connection', 'Tactile switch 5.1 x 5.1 mm, SMD, 1.5 mm actuator', '',
                EQUIVALENT),
    'C2689435': ('Hosonic', 'Crystal 40 MHz, 9 pF load, +-10 ppm at 25 C, +-10 ppm -30 to 85 C, ESR 40 ohm, '
                 '2.0 x 1.6 mm', '',
                 'Tai-Saw TZ1269D (C501798): 9 pF, +-5 ppm at 25 C, +-15 ppm -40 to 85 C, ESR 40 ohm, same pads'),
    'C9006': ('YXC', 'Crystal 25 MHz, 12 pF load, +-10 ppm, 3.2 x 2.5 mm', '',
              'Epson X1E0000210139 (C91750): 12 pF, +-10 ppm, ESR 40 ohm'),
    'C113669': ('YXC', 'Crystal 27.12 MHz, 12 pF load, +-10 ppm, 3.2 x 2.5 mm', '',
                'Epson X1E0000210860 (C255927): 12 pF, +-10 ppm, ESR 40 ohm'),
    'C21000': ('RUILON', 'PTC resettable fuse, 1.1 A hold, 2.2 A trip, 33 V, 1812', '',
               'Littelfuse 1812L110/33MR (C142747): trips at 1.95 A, 33 V, 20 A maximum fault current'),
    'C19077523': ('R+O (Hongjiacheng)', 'TVS diode, unidirectional, 400 W, 5 V stand-off, 9.2 V at 43.5 A, SMA', '',
                  'Littelfuse SMAJ5.0A (C83329): same ratings'),
    'C19077554': ('R+O (Hongjiacheng)', 'TVS diode, unidirectional, 400 W, 58 V stand-off, 93.6 V at 4.3 A, SMA', '',
                  'Littelfuse SMAJ58A (C151246): same ratings'),
    'C178227': ('Littelfuse', 'TVS diode, unidirectional, 600 W, 28 V stand-off, 31.1 to 34.4 V breakdown, '
                '45.4 V at 13.3 A, SMB', '', 'Vishay SMBJ28A-E3/52 (C553979): same ratings'),
    'C151259': ('Littelfuse', 'TVS diode, bidirectional, 600 W, 28 V stand-off, 31.1 to 34.4 V breakdown, '
                '45.4 V at 13.3 A, SMB', '', 'MDD SMBJ28CA (C115825): same ratings'),
    'C7420364': ('R+O (Hongjiacheng)', 'Schottky diode 100 V 3 A, 0.85 V at 3 A, Tj 150 C, SMA', '',
                 'MDD SS310 (C15874): 100 V 3 A, 0.85 V at 3 A, Tj 125 C'),
    'C8678': ('MDD (Microdiode)', 'Schottky diode 40 V 3 A, SMA', '',
              'Diodes Inc B340A-13-F (C85098): 40 V 3 A, 0.35 V at 0.5 A'),
    'C8598': ('CJ (Changjiang)', 'Schottky diode 40 V 1 A, SOD-123', '', 'MCC B5819W-TP (C84354): same ratings'),
    'C81598': ('ST (Shenzhen Xianke)', 'Switching diode 100 V 150 mA, SOD-123', '',
               'Vishay 1N4148W-HE3-08 (C117823): same ratings'),
    'C21519': ('TDK', 'Ferrite bead 600 ohm at 100 MHz, 2 A, 0.1 ohm, 0805', '',
               'Sunlord UPZ2012E601-2R0TF (C98308): 600 ohm, 2 A, 0.09 ohm, similar curve'),
    'C85833': ('Murata', 'Ferrite bead 600 ohm at 100 MHz, 1.3 A, 0.15 ohm, 0603', '',
               'Sunlord UPZ1608U601-1R3TF (C97000): 600 ohm, 1.3 A, 0.15 ohm'),
    'C98361': ('Sunlord', 'Power inductor 2.2 uH 20 %, saturation 6.1 A, rated 4.3 A, 48 mOhm, 4 x 4 x 2 mm', '',
               'CENKER CKCSA4020-2.2uH/M (C5291938): same ratings'),
    'C354540': ('CENKER', 'Power inductor 2.2 uH 20 %, saturation 2.6 A, rated 1.9 A, 2.5 x 2.0 x 1.25 mm', '',
                'Sunlord WPN252012H2R2MT (C98350): same ratings'),
    'C5291940': ('CENKER', 'Power inductor 6.8 uH 20 %, saturation 3.0 A, rated 2.4 A, 4 x 4 x 2 mm', '',
                 'Sunlord WPN4020H6R8MT (C97036): same ratings'),
    'C45403': ('Sunlord', 'Power inductor 10 uH 20 %, saturation 0.72 A, rated 0.77 A, 3 x 3 x 1.5 mm', '',
               'TDK VLS3015CX-100M-1 (C2044430): saturation 0.92 A, rated 1.17 A'),
    'C91630': ('Murata', 'Wire-wound inductor 560 nH 5 %, 450 mA, 0603', '',
               'Chilisin BWLS00161109R56J00 (C6473441): 560 nH 5 %, Q 17, body 0.3 mm wider'),
    'C178637': ('Panasonic', 'Hybrid aluminium electrolytic 33 uF 50 V 20 %, 6.3 x 7.7 mm, 40 mOhm at 100 kHz, 1.6 A '
                'ripple, 105 C 10000 h', '', 'Nichicon GYA1H330MCQ1GS (C507620): same size, 4000 h at 125 C'),
    'C25468': ('UNI-ROYAL', 'Thick-film resistor 0.33 ohm 1 % 1 W, 2512', '',
               'FOJAN FRL2512FR330TS (C2960712): same ratings'),
    # 0.1 % thin film for the USB eFuse's UVLO/OVLO divider (not commodity parts)
    'C852690': ('YAGEO', 'Thin-film resistor 29.4 kOhm 0.1 % 25 ppm/K 62.5 mW, 0402', '',
                'Panasonic ERA-2AEB2942X (C2074881): same ratings, no stock; FH TD03G2942BT (C667085) is 0603'),
    'C852964': ('YAGEO', 'Thin-film resistor 97.6 kOhm 0.1 % 25 ppm/K 62.5 mW, 0402', '',
                'Viking ARG02BTC9762 (C2686423): same ratings'),
    'C861327': ('YAGEO', 'Thin-film resistor 330 kOhm 0.1 % 25 ppm/K 100 mW, 0603', '',
                'Uniroyal TC0325B3303T5F (C2989388): same ratings'),
    'C54864097': ('APAQ', 'Solid polymer aluminium 100 uF 16 V 20 %, 6.3 x 4.5 mm, 40 mOhm at 100 to 300 kHz, 1.6 A '
                  'ripple, 105 C 5000 h', '', 'APAQ 160AVEA101M0645L20 (C2681191): same size, 2000 h'),
    # LED supply (C725, C726): solid polymer, nothing to dry out
    'C19270701': ('DMBJ', 'Solid polymer aluminium 100 uF 16 V 20 %, 6.3 x 5.8 mm, 40 mOhm at 100 kHz, 1.9 A ripple, '
                  '105 C 2000 h', '', 'APAQ 160AVEA101M0606 (C176323) or Nippon Chemi-Con APXK160ARA101MF611 '
                  '(C2162384): same size and ratings'),
    'C25501': ('UNI-ROYAL (Uniroyal Elec)', 'Resistor array 4 x 33 ohm 5 % 62.5 mW, 4 x 0402 convex', '',
               EQUIVALENT),
}


def info(lcsc):
    """(manufacturer, description, lifecycle, alternate) of a part, or None."""
    return PARTS.get(lcsc)


# Bought for every reader but not assembled by JLCPCB: (variants, quantity, item, manufacturer, part
# number, description, alternate). The complete parts lists (fab/jlcpcb/parts-list-<variant>.csv) add them.
NOT_ASSEMBLED = [
    (('wifi', 'lan'), 1, 'Display panel', 'commodity (Elecrow DIS16804D or the same panel)',
     '4.0in 480x480 ST7701S + GT911, 40 pins', 'IPS TFT 4.0 in 480 x 480, RGB565, capacitive touch, 40-pin 0.5 mm '
     'flex; taped on, flex into J601 (design notes, "Display mounting and flex")',
     'any panel with the same drawing and pin table (design notes)'),
    (('wifi', 'lan'), 1, 'Shield lid SHL801', 'made to drawing (fab/shield/)',
     'attractap-touch-p4-shield-lid', 'Shield lid over the ESP32-P4, 0.2 mm tin-plated steel, 36.7 x 25.7 x 3.0 mm, '
     'snapped by hand into the nine clips SH801 to SH809 after assembly (design notes, "Shield over the MCU")',
     'the same drawing in 0.2 mm nickel silver or tin-plated steel; 0.2 to 0.22 mm thick, the clips\' range'),
]

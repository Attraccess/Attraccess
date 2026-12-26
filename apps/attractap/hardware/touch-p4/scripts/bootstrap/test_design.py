"""Checks of the circuit description that need no KiCad. Run: python3 -I scripts/bootstrap/test_design.py"""
import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import check_netlist  # noqa: E402
import design  # noqa: E402
import geometry  # noqa: E402


class DesignTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = design.build()
        cls.nets = {}
        for part in cls.d.parts.values():
            for pin, net in part.nets.items():
                cls.nets.setdefault(net, []).append((part.ref, pin))

    def test_every_net_has_two_pins(self):
        self.assertEqual([n for n, pins in self.nets.items() if len(pins) < 2], [])

    def test_fitted_parts_have_a_part_number(self):
        missing = [p.ref for p in self.d.parts.values()
                   if not p.dnp and not p.ref.startswith(design.NOT_FITTED) and not p.lcsc]
        self.assertEqual(missing, [])

    def test_fitted_parts_have_parts_list_data(self):
        """manufacturer, part number, description and alternate on every line of the parts lists"""
        fitted = [p for p in self.d.parts.values() if p.lcsc and not p.dnp]
        missing = [p.ref for p in fitted if not (p.mfr and p.mpn and p.extra.get('BOM description')
                                                 and p.extra.get('Alternate'))]
        self.assertEqual(missing, [])
        ics = [p.ref for p in fitted if p.ref[0] == 'U' and not p.extra.get('Lifecycle')]
        self.assertEqual(ics, [])

    def test_every_footprint_with_a_body_has_a_3d_model(self):
        import lib_models
        folder = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'kicad', 'lib',
                              'attractap.3dshapes')
        names = {p.fp.split(':')[1] for p in self.d.parts.values() if p.lcsc}
        names.discard('NFC_Antenna_3T')                                  # copper only
        self.assertEqual(sorted(n for n in names if n not in lib_models.MODELS
                                or not os.path.exists(os.path.join(folder, n + '.stpz'))), [])

    def test_converted_3d_models_sit_on_their_pads(self):
        """pins in the holes, terminals on the pads (the converter misplaces some models)"""
        import lib_models
        import model_fit
        lib = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'kicad', 'lib')
        bad = []
        for name, (src, off, rot) in lib_models.MODELS.items():
            if not src.startswith('EasyEDA'):
                continue
            verts = model_fit.step_vertices(os.path.join(lib, 'attractap.3dshapes', name + '.stpz'))
            with open(os.path.join(lib, 'attractap.pretty', name + '.kicad_mod'), encoding='utf-8') as f:
                rects = model_fit.pad_rects(f.read())
            pv = model_fit.placed(verts, off, rot)
            fit = model_fit.score([(x, y) for x, y, z in pv if z < -model_fit.PIN_DEPTH],
                                  [(x, y) for x, y, z in pv if abs(z) < model_fit.BOTTOM], rects)
            if fit < model_fit.GOOD:
                bad.append((name, round(fit, 2)))
        self.assertEqual(bad, [])

    def test_new_ics_follow_their_makers_pin_tables(self):
        """Symbol pins and connections of the power-path ICs and the Wi-Fi module against the datasheets' pin
        tables: TI TPS25947 (SLVSFC9C) table 5-1, LM74700-Q1 (SNOSD17G) table 5-1 (DBV), TLV803 (SBVS157) DBZ
        pinout, TPS2553 (SLVS841G) table 5-1 (DBV), ESP32-C5-MINI-1 (datasheet v1.4) table 3-1."""
        from sexpr import find, first, loads
        lib = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'kicad', 'lib', 'attractap.kicad_sym')
        with open(lib, encoding='utf-8') as f:
            syms = {s[1]: s for s in find(loads(f.read()), 'symbol')}
        tables = {
            'TPS259470ARPWR': {'1': 'EN/UVLO', '2': 'OVLO', '3': 'AUXOFF', '4': '~{FLT}', '5': 'IN', '6': 'OUT',
                               '7': 'DVDT', '8': 'GND', '9': 'ILM', '10': 'ITIMER'},
            'LM74700QDBVRQ1': {'1': 'VCAP', '2': 'GND', '3': 'EN', '4': 'CATHODE', '5': 'GATE', '6': 'ANODE'},
            'TLV803SDBZR': {'1': 'GND', '2': '~{RESET}', '3': 'VDD'},
            # TPS2553 (SLVS841G) table 5-1, DBV
            'TPS2553DBVR': {'1': 'IN', '2': 'GND', '3': 'EN', '4': '~{FAULT}', '5': 'ILIM', '6': 'OUT'},
            # ESP32-C5-MINI-1 datasheet v1.4, table 3-1
            'ESP32-C5-MINI-1-N4-V1.2': dict(
                [(str(n), 'GND') for n in (1, 2, 42, 43, 46, 47, 48) + tuple(range(50, 66))]
                + [(str(n), 'NC') for n in (5, 11, 12, 13, 14, 15, 18, 25, 27, 28, 29, 30, 36, 37, 38, 41, 44, 49)]
                + [('3', '3V3'), ('4', 'IO28'), ('6', 'IO2'), ('7', 'IO3'), ('8', 'IO4'), ('9', 'IO5'), ('10', 'IO6'),
                   ('16', 'IO0'), ('17', 'IO1'), ('19', 'IO7'), ('20', 'IO8'), ('21', 'IO9'), ('22', 'IO10'),
                   ('23', 'IO13'), ('24', 'IO14'), ('26', 'IO15'), ('31', 'IO23'), ('32', 'IO24'), ('33', 'IO25'),
                   ('34', 'IO26'), ('35', 'IO27'), ('39', 'TX0'), ('40', 'RX0'), ('45', 'EN')]),
        }
        for name, table in tables.items():
            pins = {}
            for unit in find(syms[name], 'symbol'):
                for pin in find(unit, 'pin'):
                    pins[str(first(pin, 'number')[1])] = str(first(pin, 'name')[1])
            self.assertEqual(pins, table, name)
        # the eFuse: what TI says must not float is connected; AUXOFF and FLT are open-drain outputs and
        # ITIMER may stay open ("for fastest response to overcurrent events"); nothing else is open
        u105 = self.d.parts['U105']
        self.assertEqual(set(u105.nc), {'3', '4', '10'})
        for pin in ('1', '2', '5', '6', '7', '8', '9'):
            self.assertIn(pin, u105.nets)

    def test_variants(self):
        self.assertEqual({p.variant for p in self.d.parts.values()}, {'', 'lan'})
        # the Wi-Fi version must work without the lan parts: none of them may sit on a supply path
        lan = {p.ref for p in self.d.parts.values() if p.variant == 'lan'}
        self.assertIn('U401', lan)
        self.assertNotIn('U201', lan)

    def test_boot_button_is_decoupled_from_the_ethernet_line(self):
        on_txd1 = {ref for ref, _pin in self.nets['RMII_TXD1']}
        self.assertNotIn('SW202', on_txd1)
        self.assertEqual({ref for ref, _pin in self.nets['BOOT']}, {'R217', 'SW202', 'TP807'})

    def test_ethernet_pair_polarity_at_the_jack(self):
        jack = self.d.parts['J401'].nets
        self.assertEqual([jack[n] for n in ('1', '2', '5', '6')], ['MDI_RP', 'MDI_RN', 'MDI_TP', 'MDI_TN'])

    def test_buzzer_coil_is_between_its_two_pads(self):
        # pads 1 and 2 are the coil, pads 3 and 4 only hold the part: both ends on one net stay silent
        buzzer = self.d.parts['BZ701']
        self.assertEqual(buzzer.nets, {'1': 'BUZ_P', '2': 'BUZ_N'})
        self.assertEqual(buzzer.nc, {'3', '4'})

    def test_usb_efuse_opens_between_vsafe5v_and_what_the_5v_loads_stand(self):
        """TPS25947 (SLVSFC9C, 6.5): UVLO and OVLO rise at 1.183 to 1.223 V; the divider is 0.1 %. The eFuse
        must pass every vSafe5V source (USB PD R3.3 table 4.9: up to 5.5 V) and open before TLV62569 and
        PN532 reach their 6.0 V absolute maximum; EN/UVLO and OVLO stand 6.5 V up to 23 V in."""
        val = lambda ref: float(self.d.parts[ref].value.rstrip('k')) * 1e3
        r1, r2, r3 = val('R107'), val('R108'), val('R109')
        self.assertTrue(all('0.1%' in self.d.parts[r].extra.get('Rating', '') for r in ('R107', 'R108', 'R109')))
        tol = 0.001

        def trip(lo_th, hi_th, low):           # input voltage at which the pin reaches its threshold
            lo = lo_th * (r1 * (1 - tol) + r2 * (1 - tol) + r3 * (1 + tol)) / (low(1 + tol))
            hi = hi_th * (r1 * (1 + tol) + r2 * (1 + tol) + r3 * (1 - tol)) / (low(1 - tol))
            return lo, hi
        ov = trip(1.183, 1.223, lambda k: r3 * k)
        uv = trip(1.183, 1.223, lambda k: (r2 + r3) * k)
        self.assertGreater(ov[0], 5.5)
        self.assertLess(ov[1], 5.8)
        self.assertLess(uv[1], 4.5)              # a 4.75 V source with its cable drop still gets through
        self.assertLess(23 * (r2 + r3) / (r1 + r2 + r3), 6.5)

    def test_dc_input_clamps_surges_of_both_polarities(self):
        """A bidirectional TVS at the connector (behind the fuse, ahead of the reverse-polarity diode), the
        diode rated 100 V, the unidirectional TVS at the converter (design notes, "Power")."""
        d107, d105, d106 = (self.d.parts[r] for r in ('D107', 'D105', 'D106'))
        self.assertEqual((d107.mpn, d107.nets), ('SMBJ28CA', {'1': 'VDC_F', '2': 'GND'}))
        self.assertEqual((d105.mpn, d105.nets), ('SS310', {'1': 'VDC_R', '2': 'VDC_F'}))
        self.assertEqual((d106.mpn, d106.nets), ('SMBJ28A', {'1': 'VDC', '2': 'GND'}))

    # Capacitors inside the Wi-Fi module on its 3V3 pin (ESP32-C5-MINI-1 datasheet v1.4, figure 8-1): C6, C21
    # and C29 of 10 uF, C19, C20 and C26 of 1 uF, C4, C8, C12 and C15 of 100 nF, C14 of 10 nF. No part
    # numbers are published, so they count at their full value.
    WIFI_MODULE_UF = 3 * 10 + 3 * 1 + 4 * 0.1 + 0.01

    def rail_capacitance(self, nets):
        """Every capacitor from one of these nets to ground, in uF at 3.3 V: Samsung's DC-bias data where the
        board has it, the full value for the parts without data."""
        at_3v3 = {'CL10A106KP8NNNC': 4.46, 'CL21A226MAQNNNE': 13.69}
        total = 0.0
        for p in self.d.parts.values():
            if p.ref.startswith('C') and set(p.nets.values()) & nets and 'GND' in p.nets.values():
                nominal = float(p.value.split('/')[0].replace('u', 'e-6').replace('n', 'e-9').replace('p', 'e-12')) * 1e6
                total += at_3v3.get(p.mpn, nominal)
        return total

    def test_3v3_converter_output_capacitance_is_in_tis_table(self):
        """TLV62569 (SLVSDG1C table 4): 2.2 uH is proven with 10, 22 and 2 x 22 uF, effective +20 / -50 %,
        so at most 52.8 uF (TI's answer on E2E, thread 980956) and at least 5 uF. Every capacitor on the rail
        counts, the PHY's behind its ferrite too."""
        shared = self.rail_capacitance({'+3V3', 'PHY_3V3'})
        self.assertLess(shared, 52.8)
        self.assertGreater(shared, 22.0)
        self.assertNotIn('+3V3', self.d.parts['U301'].nets.values())

    def test_wifi_converter_output_capacitance_is_in_tis_table(self):
        """The Wi-Fi module's own TLV62569 (U302): the 22 uF and 100 nF at the module and the module's own
        33.41 uF, inside the same 5 to 52.8 uF."""
        radio = self.rail_capacitance({'+3V3_WIFI'}) + self.WIFI_MODULE_UF
        self.assertLess(radio, 52.8)
        self.assertGreater(radio - self.WIFI_MODULE_UF, 5.0)       # TI's smallest proven value even without them
        self.assertEqual({p.ref for p in self.d.parts.values() if p.ref.startswith('C')
                          and '+3V3_WIFI' in p.nets.values() and 'GND' in p.nets.values()}, {'C301', 'C302'})

    def test_wifi_module_supply_is_always_on_and_carries_its_pull_ups(self):
        """U302 starts with the 5 V rail like U103 (EN through 100 k, no switch), and everything that sets
        the module's pins at reset hangs on the module's own rail: EN RC, IO28 pull-up, SDIO pull-ups."""
        u302 = self.d.parts['U302']
        self.assertEqual((u302.mpn, u302.nets['4'], u302.nets['1']), ('TLV62569DBVR', '+5V', 'WIFI_BUCK_EN'))
        self.assertEqual({ref for ref, _pin in self.nets['WIFI_BUCK_EN']}, {'U302', 'R310'})
        self.assertEqual(self.d.parts['R310'].nets, {'1': '+5V', '2': 'WIFI_BUCK_EN'})
        self.assertEqual(self.d.parts['U301'].nets['@3V3'], '+3V3_WIFI')
        for net in ('C5_EN', 'C5_IO28', 'SDIO_CMD', 'SDIO_D0', 'SDIO_D1', 'SDIO_D2', 'SDIO_D3'):
            pulls = [r for r, _pin in self.nets[net] if r.startswith('R') and '+3V3_WIFI' in self.d.parts[r].nets.values()]
            self.assertEqual(len(pulls), 1, net)
            self.assertFalse(any(r.startswith('R') and '+3V3' in self.d.parts[r].nets.values()
                                 for r, _pin in self.nets[net]), net)

    def test_wifi_module_strapping_pins(self):
        """ESP32-C5-MINI-1 datasheet v1.4, chapter 4: IO28 high at reset boots from flash (10 k pull-up,
        HDG 1.3.9; the boot test point pulls it low for download), IO27 keeps its internal pull-up, IO26, IO25
        and IO3 (MTDI) stay open, IO7 (SDIO D1, the JTAG-source strap) has its 51 k pull-up."""
        u = self.d.parts['U301']                    # pins by name here; check-netlist checks the numbers
        self.assertTrue({'@IO26', '@IO27', '@IO25', '@IO3', '@IO2'} <= u.nc)
        self.assertEqual((u.nets['@IO28'], u.nets['@IO7']), ('C5_IO28', 'SDIO_D1'))
        self.assertEqual({r for r, _pin in self.nets['C5_IO28']}, {'U301', 'R303', 'TP811'})
        self.assertEqual(self.d.parts['R303'].value, '10k')
        # SDIO on the C5's fixed pins (esp-hosted-mcu 3.1.0): CLK IO9, CMD IO10, D0 IO8, D1 IO7, D2 IO14, D3 IO13
        self.assertEqual([u.nets['@' + n] for n in ('IO9', 'IO10', 'IO8', 'IO7', 'IO14', 'IO13')],
                         ['SDIO_CLK', 'SDIO_CMD', 'SDIO_D0', 'SDIO_D1', 'SDIO_D2', 'SDIO_D3'])

    def test_each_source_reaches_the_5v_rail_through_a_blocking_switch(self):
        # ideal diodes: controller anode and MOSFET source on the input, cathode and drain on +5V
        for ic, fet, source in (('U106', 'Q101', '+5V_POE'), ('U107', 'Q102', '+5V_DC')):
            ctl, q = self.d.parts[ic].nets, self.d.parts[fet].nets
            self.assertEqual((ctl['6'], ctl['3'], ctl['4']), (source, source, '+5V'))
            self.assertEqual((q['2'], q['3'], q['1']), (source, '+5V', ctl['5']))
        # the USB eFuse: IN on the connector side, OUT on the rail
        self.assertEqual((self.d.parts['U105'].nets['5'], self.d.parts['U105'].nets['6']), ('+5V_USB', '+5V'))
        # nothing else joins a source to the rail
        for ref, p in self.d.parts.items():
            nets = set(p.nets.values())
            if '+5V' in nets and nets & {'+5V_USB', '+5V_POE', '+5V_DC'}:
                self.assertIn(ref, ('U105', 'U106', 'U107', 'Q101', 'Q102'), ref)

    def test_dc_input_capacitors_keep_their_capacitance_at_24_v(self):
        # The 10 uF / 50 V X5R part of this size (a basic part, so tempting) keeps 1.35 uF at 24 V. Large at
        # low voltage and small at high voltage, it lets the input swing to 45 V when a live 24 V supply is
        # plugged in; the converter stands 40 V. The 100 V X7R part keeps 1.53 uF and swings to 37.5 V.
        for ref in ('C112', 'C113', 'C117'):
            part = self.d.parts[ref]
            self.assertEqual((part.value, part.lcsc, part.fp), ('2.2u/100V', 'C170101', design.STD_FP['C1206']))

    def test_unpowered_sources_have_a_bleed_resistor(self):
        for net in ('+5V_USB', '+5V_DC'):
            to_ground = [ref for ref, _pin in self.nets[net] if ref.startswith('R') and
                         'GND' in self.d.parts[ref].nets.values()]
            self.assertEqual(len(to_ground), 1, net)


    def test_tamper_sensors(self):
        # hall switch: supply, output to the IO expander's P6 (pin 11), ground. Both versions have it.
        hall = self.d.parts['U703']
        self.assertEqual(hall.nets, {'1': '+3V3', '2': 'DOCK_N', '3': 'GND'})
        self.assertEqual(self.d.parts['U602'].nets['11'], 'DOCK_N')
        # accelerometer: on the touch bus, I2C mode (CS high), address pin pulled up
        acc = self.d.parts['U702']
        self.assertEqual((acc.nets['1'], acc.nets['4'], acc.nets['2']), ('I2C0_SCL', 'I2C0_SDA', '+3V3'))
        self.assertEqual({ref for ref, _pin in self.nets[acc.nets['3']]}, {'U702', 'R706'})
        # proximity sensor: on the touch bus, the two cathode pins joined and on nothing else, emitter
        # and receiver on 3.3 V, the open-drain interrupt with a pull-up and a test point
        prox = self.d.parts['U704']
        self.assertEqual((prox.nets['8'], prox.nets['7'], prox.nets['1']), ('I2C0_SCL', 'I2C0_SDA', 'GND'))
        self.assertEqual((prox.nets['3'], prox.nets['4']), ('+3V3', '+3V3'))
        self.assertEqual(sorted(self.nets[prox.nets['2']]), [('U704', '2'), ('U704', '5')])
        self.assertEqual({ref for ref, _pin in self.nets[prox.nets['6']]}, {'U704', 'R707', 'TP815'})
        self.assertEqual({hall.variant, acc.variant, prox.variant}, {''})


class GeometryTest(unittest.TestCase):
    def behind_metal_back(self, pin, margin=0.0):
        x, y = geometry.JACK_X + pin[0], geometry.JACK_Y + pin[1]
        x1, y1, x2, y2 = geometry.LCM
        return x1 - margin < x < x2 + margin and y1 - margin < y < y2 + margin

    def test_no_48_v_pin_behind_the_display(self):
        # The jack's pins stand out of the display side of the board, behind the lower right corner of
        # the display. The two 48 V pins must be beside the LCD module's metal back, not behind it
        # (0.3 mm: half the pin).
        for pin in geometry.JACK_PINS_48V:
            self.assertFalse(self.behind_metal_back(pin, 0.3), pin)
        # the others are behind it: this is why DISPLAY_GAP has a lower limit
        self.assertTrue(any(self.behind_metal_back(pin) for pin in geometry.JACK_PINS_OTHER))

    def test_display_clears_the_clipped_pins(self):
        self.assertGreaterEqual(geometry.DISPLAY_GAP[0] - geometry.JACK_PIN_CLIPPED, 0.5)
        self.assertLessEqual(geometry.DISPLAY_GAP[1], 2.0)      # the flex's S-bend through the slot
        self.assertGreaterEqual(geometry.DISPLAY_GAP[0], geometry.FLEX_CHIP_H + 0.2)  # the folded touch chip
        self.assertTrue(geometry.DISPLAY_GAP[0] <= geometry.DISPLAY_GAP_SET <= geometry.DISPLAY_GAP[1])

    def test_flex_slot_between_stiff_part_and_connector(self):
        g = geometry
        lens_edge = g.LENS[3]
        # the strip bends down right past the stiff part, over the slot, +-0.5 mm for the measurement and
        # the bend; the slot is long enough for a shallow, straight run into J601
        stiff_end = lens_edge - g.FLEX_STIFF_END
        self.assertGreaterEqual(stiff_end - 1.5, g.SLOT[1])
        self.assertLessEqual(stiff_end + 1.5, g.SLOT[3])
        self.assertGreaterEqual(g.SLOT[3] - g.SLOT[1], 10.0)
        self.assertGreaterEqual(g.SLOT[1], 72.3 + 0.8)          # J601's opening (its courtyard edge)
        self.assertGreaterEqual(g.SLOT[2] - g.SLOT[0], g.FLEX_STRIP_W + 1.0)
        self.assertAlmostEqual((g.SLOT[0] + g.SLOT[2]) / 2, 43.85)  # centred on J601
        # the flex must reach into J601: its end lies past the opening even after the S-bend
        s_bend = 2 * (math.pi / 2 * 0.75) + (max(g.DISPLAY_GAP) + 1.6 - 1.5)  # two 0.75 mm bends, path
        reach = lens_edge - g.FLEX_END + s_bend - 1.5          # where the end lands on the component side
        self.assertLess(reach, 72.3 - 3.0)                      # at least 3 mm into the connector

    def test_ground_pads_clear_of_the_folded_flex(self):
        x1, y1, x2, y2 = geometry.FLEX_BEHIND_LCD
        h = geometry.LCD_GROUND_PAD / 2
        for x, y in geometry.LCD_GROUND_PADS:
            self.assertFalse(x - h < x2 and x + h > x1 and y - h < y2 and y + h > y1, (x, y))

    def test_jack_opens_into_the_cut_away(self):
        front = geometry.JACK_Y + 13.32
        self.assertGreaterEqual(front, geometry.NOTCH_Y)
        self.assertLess(front - geometry.NOTCH_Y, 0.5)

    def test_proximity_sensor_sees_plain_dock_plate(self):
        # the emitter's light on the dock's plate ends before the holder of the dock's magnet
        ex, ey = geometry.PROX[0], geometry.PROX[1] + geometry.PROX_EMITTER_DY
        spot = geometry.DOCK_PLATE * math.tan(math.radians(geometry.PROX_BEAM_DEG))
        holder = math.hypot(ex - geometry.HALL[0], ey - geometry.HALL[1]) - geometry.MAGNET_RING_R
        self.assertGreater(holder, spot)
        # and before the plate's openings under the Ethernet jack and the PoE module
        for x1, y1, x2, y2 in geometry.DOCK_OPENINGS:
            self.assertGreater(math.hypot(max(x1 - ex, 0, ex - x2), max(y1 - ey, 0, ey - y2)), spot)

    def test_led_ring_is_even_and_round_the_tile_centre(self):
        # 16 LEDs on a ring round the tile's centre, LED_RING_X to the sides and LED_RING_Y up and down, four
        # per side, evenly spaced on each side; round a corner the mean of the two sides' pitches, so no step
        # along the ring differs from another by more than 9 %; each cut-out 1.03 mm or more from the loop's
        # copper above and below it, 0.43 mm beside it
        leds = geometry.LEDS
        cx, cy = geometry.TILE_C
        sx, sy = geometry.LED_RING_X, geometry.LED_RING_Y
        self.assertEqual(len(leds), geometry.LED_COUNT)
        self.assertEqual(geometry.ANT_C, geometry.TILE_C)
        for x, y, rot in leds:
            if rot in (0, 180):
                self.assertAlmostEqual(abs(y - cy), sy)
            else:
                self.assertAlmostEqual(abs(x - cx), sx)
        steps = [abs(xb - xa) + abs(yb - ya) for (xa, ya, _), (xb, yb, _) in zip(leds, leds[1:] + leds[:1])]
        pitches = (geometry.LED_PITCH_X, geometry.LED_PITCH_Y, (geometry.LED_PITCH_X + geometry.LED_PITCH_Y) / 2)
        for d in steps:
            self.assertTrue(any(abs(d - p) < 1e-6 for p in pitches), d)
        self.assertLess(max(steps) / min(steps), 1.09)
        hw = max(geometry.ANT_W / 2 + 0.4, geometry.ANT_COPPER_W / 2)      # loop copper: feed pad, outer track
        hh = geometry.ANT_COPPER_H / 2
        for x1, y1, x2, y2 in geometry.led_cutouts():
            side, row = max(cx - hw - x2, x1 - cx - hw), max(cy - hh - y2, y1 - cy - hh)
            self.assertGreaterEqual(max(side - 0.43, row - 1.03), -1e-6)

    def test_gap_round_the_nfc_loop_lies_between_two_leds_and_has_no_screw(self):
        # board_setup.py keeps the copper round the loop open between the loop's right edge and the Ethernet
        # cut-away. The LED ring's 5 V rail is open there too (routes_board.led_ring); no LED, and no
        # mounting hole with its metal screw and insert, may stand in it.
        x1, y1, x2, y2 = geometry.NFC_GAP
        self.assertGreater(x2, geometry.ANT_C[0] + geometry.ANT_W / 2)
        for cx1, cy1, cx2, cy2 in geometry.led_cutouts(1.5):
            self.assertFalse(cx1 < x2 and cx2 > x1 and cy1 < y2 and cy2 > y1)
        r = geometry.MOUNT_KEEPOUT_R
        for hx, hy in geometry.MOUNT_HOLES:
            self.assertFalse(x1 - r < hx < x2 + r and y1 - r < hy < y2 + r)

    def test_led_data_filter_sits_at_the_led_after_the_gap(self):
        # the data line crosses the gap between led_gap_index() and the next LED; that LED's input is the
        # filtered one (circuit_io.GAP_LED), the filter's resistor stands in the gap, its capacitor outside it
        import circuit_io
        import placement
        self.assertEqual(placement.led_gap_index() + 1, circuit_io.GAP_LED)
        k = placement.led_gap_index()
        x1, y1, x2, y2 = geometry.NFC_GAP
        rx, ry = placement.led_frame(k)(geometry.LED_PITCH_Y / 2, 0.75)
        self.assertTrue(x1 < rx < x2 and y1 + 0.8 < ry < y2 - 0.8)
        cx, cy = placement.led_frame(k + 1)(*placement.LED_FILTER_C)
        self.assertFalse(x1 - 1 < cx < x2 + 1 and y1 - 1 < cy < y2 + 1)

    def test_mounting_hole_bosses_clear_the_tap_tile(self):
        # the case's boss round each hole keeps its distance from the tile's body (the LED ring plus a margin,
        # rounded corners of 5 to 6 mm: 5 mm is the worse case), and each hole has board round it
        cx, cy = geometry.TILE_C
        half_x = geometry.LED_RING_X + geometry.TILE_BODY_MARGIN
        half_y = geometry.LED_RING_Y + geometry.TILE_BODY_MARGIN
        for hx, hy in geometry.MOUNT_HOLES:
            for corner in (5.0, geometry.TILE_BODY_CORNER):
                dx, dy = max(abs(hx - cx) - (half_x - corner), 0), max(abs(hy - cy) - (half_y - corner), 0)
                self.assertGreaterEqual(math.hypot(dx, dy) - corner - geometry.TILE_BOSS_R, geometry.TILE_BOSS_GAP,
                                        (hx, hy))
            web = geometry.MOUNT_HOLE_R + geometry.MOUNT_WEB
            self.assertTrue(web <= hx <= geometry.BOARD_W - web and web <= hy <= geometry.BOARD_H - web)
            if hy > geometry.NOTCH_Y - web and (hx, hy) != geometry.ETH_TAB_HOLE:
                self.assertLessEqual(hx, geometry.NOTCH_X - web)
            if hy > geometry.POCKET_Y - web:
                self.assertGreaterEqual(hx, geometry.POCKET_X + web)

    def test_stack_up_matches_the_layer_count(self):
        # one dielectric between every two copper layers, and a board of 1.6 mm (JLCPCB: +-10 %)
        layers = geometry.COPPER_LAYERS
        self.assertIn(layers, geometry.STACKUP)
        for count, (_name, dielectrics) in geometry.STACKUP.items():
            self.assertEqual(len(dielectrics), count - 1)
            total = (sum(d[1] for d in dielectrics) + 2 * geometry.COPPER_OUTER + (count - 2) * geometry.COPPER_INNER)
            self.assertAlmostEqual(total, 1.6, delta=0.16)

    def test_no_pour_within_2_mm_of_the_48_v_pad_of_the_barrier_capacitor(self):
        # C102 bridges the PoE barrier. Its 48 V pad is the right one (the part is turned by 180 degrees);
        # the pours of the other layers must end 3 mm from it (the isolation rule), which only the keep-out
        # can see to.
        import placement
        placed = {}
        placement.place(type('B', (), {'put': lambda self, ref, x, y, rot=0: placed.__setitem__(ref, (x, y, rot)),
                                       'row': lambda *a: None})())
        x, y, rot = placed['C102']
        self.assertEqual(rot, 180)
        (w, h), px = geometry.BARRIER_CAP_PAD, geometry.BARRIER_CAP_PAD_X
        pad = (x + px - w / 2, y - h / 2, x + px + w / 2, y + h / 2)
        x1, y1, x2, y2 = geometry.POE_PRIMARY[1]
        self.assertLessEqual(y1, pad[1] - 3.0)
        self.assertLessEqual(x1, pad[0] - 3.0)
        self.assertGreaterEqual(x2, geometry.BOARD_W)

    def test_room_for_the_plug(self):
        # plug with boot (30 mm) and the cable's bend into the wall (19 mm for a 5.5 mm cable)
        self.assertGreaterEqual(geometry.BOARD_H - geometry.NOTCH_Y, 49.0)

    def test_tab_in_the_ethernet_cut_away_holds_its_hole_and_leaves_the_plug_room(self):
        # the board round the fourth hole: MOUNT_WEB to the tab's edges and to the lower board edge; above the
        # tab the cut-away stays open for the plug with its boot (the stiffest common patch cables end 31 mm
        # below the jack's opening, y 92.8); the screw's head lies on the tab, not over the open cut-away
        hx, hy = geometry.ETH_TAB_HOLE
        web = geometry.MOUNT_HOLE_R + geometry.MOUNT_WEB
        self.assertIn(geometry.ETH_TAB_HOLE, geometry.MOUNT_HOLES)
        self.assertGreater(hx + geometry.MOUNT_HOLE_R, geometry.NOTCH_X)      # it does need the tab
        self.assertGreaterEqual(geometry.ETH_TAB_X, hx + web)
        self.assertLessEqual(geometry.ETH_TAB_X, geometry.BOARD_W - 10)       # the plug's 12 mm stay mostly open
        self.assertLessEqual(hy, geometry.BOARD_H - web)
        self.assertGreaterEqual(geometry.ETH_TAB_TOP - 92.8, 31 + 5)
        head = 2.75                                                           # M3 pan head, 5.5 mm across
        self.assertGreaterEqual(hy - head, geometry.ETH_TAB_TOP)
        self.assertLessEqual(hx + head, geometry.ETH_TAB_X)


class FootprintLibraryTest(unittest.TestCase):
    """The project's footprints: what the converter delivered, after the repairs in make_lib.py."""

    FOLDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'kicad', 'lib', 'attractap.pretty')

    @staticmethod
    def pads(path):
        """[(x1, y1, x2, y2)] of the solder paste openings and [(x, y, radius)] of the plated holes."""
        from sexpr import find, first, loads
        paste, holes = [], []
        with open(path, encoding='utf-8') as file:
            tree = loads(file.read())
        for pad in find(tree, 'pad'):
            at, size = first(pad, 'at'), first(pad, 'size')
            x, y, w, h = float(at[1]), float(at[2]), float(size[1]), float(size[2])
            if len(at) > 3 and float(at[3]) % 180 == 90:
                w, h = h, w
            if any(str(v).endswith('.Paste') for v in first(pad, 'layers')[1:]):
                paste.append((x - w / 2, y - h / 2, x + w / 2, y + h / 2))
            if pad[2] == 'thru_hole':
                drill = [float(v) for v in first(pad, 'drill')[1:] if str(v).replace('.', '').isdigit()]
                holes.append((x, y, max(drill) / 2))
        return paste, holes

    def test_no_solder_paste_on_a_plated_hole(self):
        # Paste printed over a hole runs into it. The converted PN532 footprint had one opening over its
        # whole exposed pad and one more on each of the four thermal vias in it, on both sides of the board.
        found = []
        for file in sorted(os.listdir(self.FOLDER)):
            paste, holes = self.pads(os.path.join(self.FOLDER, file))
            for x, y, r in holes:
                for x1, y1, x2, y2 in paste:
                    if math.hypot(x - min(max(x, x1), x2), y - min(max(y, y1), y2)) < r:
                        found.append((file, x, y))
        self.assertEqual(found, [])

    def test_nfc_chip_has_paste_on_half_of_its_exposed_pad(self):
        paste, holes = self.pads(os.path.join(self.FOLDER, 'QFN-40_L6.0-W6.0-P0.50-BL-EP.kicad_mod'))
        self.assertEqual(len(holes), 4)
        windows = [p for p in paste if p[2] - p[0] > 1.0]        # the pins' openings are 0.28 mm wide
        covered = sum((x2 - x1) * (y2 - y1) for x1, y1, x2, y2 in windows) / 4.42 ** 2
        self.assertEqual(len(windows), 8)
        self.assertTrue(0.45 < covered < 0.75, covered)


class SilkscreenTest(unittest.TestCase):
    """The routed board in kicad/: every part a technician looks for carries its designator on the silkscreen."""

    def test_every_required_part_has_a_silkscreen_designator(self):
        import re
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'kicad', 'attractap-touch-p4.kicad_pcb')
        text = open(path).read()
        refs = re.findall(r'\n\t\(footprint "[^"]+"\n\t\t\(layer "F\.Cu"\)(?:\n\t\t\(.*)*?\n\t\t\(property "Reference" "([^"]+)"', text)
        silk = set(re.findall(r'\n\t\(gr_text "([^"]+)"\n\t\t\(at [^)]*\)\n\t\t\(layer "F\.SilkS"\)', text))
        self.assertGreater(len(refs), 250)
        need = [r for r in refs if re.match(r'[A-Z]+', r).group(0) in design.SILK_REQUIRED]
        self.assertGreater(len(need), 60)
        self.assertEqual([r for r in need if r not in silk], [])


class ReleaseTest(unittest.TestCase):
    def test_revision_history_in_the_development_page_matches_the_title_block(self):
        import re
        import build_sch
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', '..', '..',
                            'docs', 'en', 'hardware', 'touch-p4', 'development.md')
        rows = re.findall(r'^\| ([A-Z]) +\| (\d{4}-\d\d-\d\d) +\| (.+?) +\|$', open(path).read(), re.M)
        self.assertEqual([(d, c) for _rev, d, c in rows], [(d, c) for d, c in build_sch.HISTORY])
        self.assertEqual({rev for rev, _d, _c in rows}, {build_sch.REV})


class I2cBusTest(unittest.TestCase):
    """The address check must catch what happened on an earlier reader: two devices at 0x24."""

    values = {'U1': 'TCA9554PWR', 'U2': 'PN5321A3HN/C106', 'R1': '2.2k', 'U3': 'ESP32-P4NRW32X', 'U9': 'SHT40'}

    def bus(self, a0, a1, a2, extra=()):
        got = {('U1', '1'): a0, ('U1', '2'): a1, ('U1', '3'): a2, ('U1', '14'): 'BUS_SCL',
               ('U2', '27'): 'BUS_SCL', ('R1', '2'): 'BUS_SCL', ('U3', '5'): 'BUS_SCL'}
        got = {pin: net for pin, net in got.items() if net is not None}     # None: pin not connected
        got.update(extra)
        return check_netlist.i2c_buses(got, self.values)

    def test_distinct_addresses_pass(self):
        self.assertEqual(self.bus('GND', 'GND', 'GND'), 0)

    def test_address_clash_is_reported(self):
        self.assertEqual(self.bus('GND', 'GND', '+3V3'), 1)          # expander strapped to 0x24

    def test_floating_address_pin_is_reported(self):
        self.assertEqual(self.bus('GND', 'GND', None), 1)

    def test_unlisted_device_is_reported(self):
        self.assertEqual(self.bus('GND', 'GND', 'GND', {('U9', '1'): 'BUS_SCL'}), 1)


if __name__ == '__main__':
    unittest.main()

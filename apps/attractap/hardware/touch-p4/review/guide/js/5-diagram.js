/* ---------- block diagram ---------- */
(function(){
  const B = (x, y, w, h, t, s, k) => `<rect class="bd-box ${k ? 'k' : ''}" x="${x}" y="${y}" width="${w}" height="${h}" rx="7"/><text class="bd-t" x="${x + w / 2}" y="${y + (s ? h / 2 - 2 : h / 2 + 4)}" text-anchor="middle" font-weight="600">${t}</text>${s ? `<text class="bd-s" x="${x + w / 2}" y="${y + h / 2 + 12}" text-anchor="middle">${s}</text>` : ''}`;
  const L = (d, c, lab, lx, ly) => `<path class="bd-l ${c}" d="${d}" marker-end="url(#ar${c})"/>${lab ? `<text class="bd-lt" x="${lx}" y="${ly}">${lab}</text>` : ''}`;
  let s = `<svg viewBox="0 0 980 470"><defs>${['p', 'd', ''].map(c => `<marker id="ar${c}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="var(${c === 'p' ? '--s2' : c === 'd' ? '--s1' : '--mut'})"/></marker>`).join('')}</defs>`;
  // power column
  s += B(10, 20, 150, 46, 'DC 12–24 V', 'jack + WAGO, TVS, PTC');
  s += B(10, 90, 150, 46, 'USB-C (service)', 'ESD, VBUS TVS');
  s += B(10, 160, 150, 46, 'PoE 802.3af', 'RJ45 centre taps');
  s += B(200, 20, 130, 46, 'U104 AP63205', 'buck → 5 V, 2 A');
  s += B(200, 90, 130, 46, 'U105 eFuse', 'TPS259470A');
  s += B(200, 160, 130, 46, 'U102 DP9900M', 'isolated → 5 V');
  s += B(360, 20, 110, 46, 'U107 + Q102', 'ideal diode');
  s += B(360, 160, 110, 46, 'U106 + Q101', 'ideal diode');
  s += B(500, 80, 70, 70, '+5V', 'rail', 1);
  s += L('M160,43H198', 'p') + L('M160,113H198', 'p') + L('M160,183H198', 'p') + L('M330,43H358', 'p') + L('M330,183H358', 'p');
  s += L('M470,43H485V100H498', 'p') + L('M330,113H498', 'p') + L('M470,183H485V130H498', 'p');
  // rails
  s += B(610, 10, 140, 40, 'U302 TLV62569', '+3V3_WIFI'); s += B(610, 60, 140, 40, 'U103 TLV62569', '+3V3');
  s += B(610, 110, 140, 40, 'U705 TPS2553', 'LED supply ≤ 0.33 A'); s += B(610, 160, 140, 40, 'U601 AP3032', 'backlight boost');
  s += B(790, 60, 140, 40, 'U202 TLV62569', 'VDD_HP 1.1 V (P4 EN)');
  s += L('M570,100H590V30H608', 'p') + L('M570,110H608V80', 'p') + L('M570,120H590V130H608', 'p') + L('M570,130H590V180H608', 'p') + L('M750,80H788', 'p');
  s += `<text class="bd-lt" x="500" y="170">also: PN532, buzzer</text>`;
  // data part
  s += B(380, 270, 170, 70, 'U201 ESP32-P4', '400 MHz, 32 MB PSRAM', 1);
  s += B(130, 250, 170, 46, 'U301 ESP32-C5-MINI-1', 'Wi-Fi 6, BLE, PCB antenna');
  s += B(130, 320, 170, 46, 'U401 IP101GRI', '10/100 PHY → J401');
  s += B(630, 240, 170, 46, 'J601 display 40-pin', 'ST7701S 480×480, GT911');
  s += B(630, 300, 170, 46, 'U501 PN532', 'loop 35×37 mm, 13.56 MHz');
  s += B(630, 360, 170, 46, 'U602 IO expander', 'panel SPI, PHY reset, sense');
  s += B(380, 380, 170, 46, 'U203 flash 16 MB', 'quad SPI');
  s += B(130, 400, 170, 46, 'J101 USB-C', 'USB Serial/JTAG');
  s += B(830, 300, 140, 46, 'Sensors', 'LIS2DH12, VCNL4040');
  s += B(830, 360, 140, 46, 'U701 → 16 LEDs', 'SK6812MINI-E');
  s += L('M378,290H302', 'd', 'SDIO 4-bit', 318, 284) + L('M378,325H302V343', 'd', 'RMII', 320, 320);
  s += L('M552,280H628V263', 'd', 'RGB565', 566, 274) + L('M552,315H628', 'd', 'I2C1', 590, 310) + L('M552,330H610V383H628', 'd', 'I2C0', 576, 360);
  s += L('M465,342V378', 'd') + L('M378,335H340V423H302', 'd', 'USB', 344, 415) + L('M800,383H815V323H828', 'd', 'I2C0', 806, 318) + L('M552,338H600V430H880V408', 'd', 'GPIO47', 700, 444);
  s += '</svg>';
  $('#blockdiag').innerHTML = s;
})();

/* ---------- grades ---------- */
$('#grades').innerHTML = '<tr><th>#</th><th>Area</th><th class="num">Weight</th><th class="num">Grade</th></tr>' +
  [['1','Circuit correctness','15 %','A'],['2','Power and protection','12 %','A'],['3','Schematic readability','10 %','A−'],['4','Parts and BOM','8 %','A−'],['5','Stack-up and layout','15 %','B+'],['6','Fabrication','7 %','A−'],['7','Assembly and silkscreen','8 %','A−'],['8','Test and bring-up','5 %','A−'],['9','EMC, radio and safety','10 %','A−'],['10','Verification','5 %','A−'],['11','Process and documentation','5 %','A'],['','Overall','','A− (3.75)']]
  .map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td class="num">${r[2]}</td><td class="num grade">${r[3]}</td></tr>`).join('') +
  '<tr><td colspan="4" style="color:var(--mut);font-size:12.5px">Below A−: 5.3 MCU decoupling (C+), 5.5 crystal tracks (B+), 9.3 radio (B, to be re-graded for the C5\'s PCB antenna). Self-assessed; we would like to know where you disagree.</td></tr>';

/* ---------- simulation report ---------- */
$('#simrep').innerHTML = esc(D.simReport || '').replace(/^(\s+)ok /gm, '$1<span class="ok">ok</span> ').replace(/^(\s+)FAIL /gm, '$1<span class="fail">FAIL</span> ');


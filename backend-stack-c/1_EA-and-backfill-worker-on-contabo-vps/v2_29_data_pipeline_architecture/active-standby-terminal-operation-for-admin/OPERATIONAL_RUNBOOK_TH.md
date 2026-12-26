# คู่มือปฏิบัติงานผู้ดูแลระบบ: การสลับระบบ MT5 Terminal (Active ↔ Hot-Standby)

## MT5 Terminal Promotion Operational Runbook (Thai Edition)

**เอกสารอ้างอิง:**

- สถาปัตยกรรมระบบ: [`ACTIVE-STANDBY-TERMINAL-ARCHITECTURE.md`](../ACTIVE-STANDBY-TERMINAL-ARCHITECTURE.md)
- รายงานสรุปงาน: [`active-standby-terminal-manifest-work-completion.md`](../active-standby-terminal-manifest-work-completion.md)
- รันบุ๊คหลัก: [`docs/runbooks/mt5-terminal-promote.md`](../../../../docs/runbooks/mt5-terminal-promote.md)
- สคริปต์สลับระบบอัตโนมัติ: [`promote_terminal.bat`](./promote_terminal.bat) ซึ่งเป็นเมนูบาง ๆ ครอบเครื่องมือ 3 ตัวในโฟลเดอร์เดียวกัน:
  [`switch_collector_terminal.py`](./switch_collector_terminal.py) (โค้ดเดียวที่แก้ค่า Service และแก้เฉพาะ `--export-dir`),
  [`verify_terminal_exports.py`](./verify_terminal_exports.py) (ตรวจความพร้อมของ Terminal แบบอ่านอย่างเดียว) และ
  [`generate_frozen_preset.py`](./generate_frozen_preset.py) (สร้าง Preset สำหรับ Frozen Baseline)
- ปรับปรุงเมื่อ 2026-11-10 ให้ตรงกับโค้ดจริงและช่วงรัน Stage B3 (แก้หัวข้อ 1–7 และเพิ่มหัวข้อ 9–10) และปรับอีกครั้งเมื่อ 2026-11-14 หลังรันบน VPS จริงครั้งแรก (โครงสร้างจริงของ A, สตริงจริงของ Service, การสร้าง B) และเมื่อ 2026-11-21 หลังซ้อมแบบแห้ง (หัวข้อ 9.8 และ 10.4) บันทึกส่งต่องาน:
  `docs/handoffs/2026-11-10-stack-d-b3-terminal-b-standby-prep.md` **ที่รันบน VPS จริงแล้ว:** ตัวตรวจ (verifier), `switch_collector_terminal.py status`, การแก้ตัว Export ปฏิทินข่าว และการสร้างกับตรวจ B (หัวข้อ 9 ตามสูตรที่แก้แล้ว) **ที่ยังไม่เคยรันบน VPS:** `plan` และ `apply` ของเครื่องมือสลับกับเมนู (แก้เครื่องมือหลังรันครั้งแรก), Watchdog, Frozen Preset, การรัน Collector บนฐานข้อมูลชั่วคราว, การ Promote และการซ้อมใด ๆ

---

## 1. บทนำและหลักการทำงาน

ระบบ MetaTrader 5 (MT5) ของ Pipeline ข้อมูล v6 มีการคำนวณ Indicator ตระกูล EDT ซึ่งต้องมีการปรับแต่งค่าพารามิเตอร์และจุด Anchor ตามสภาพตลาดที่เปลี่ยนไป

เพื่อป้องกันไม่ให้การปรับแต่งค่าไปกระทบหรือเขียนทับข้อมูลประวัติ (~3,000 แท่งเทียน) บน Production โดยที่ผู้ดูแลระบบยังไม่ได้ตรวจสอบความถูกต้อง ระบบจึงถูกออกแบบให้ทำงานแบบ **Active / Hot-Standby** โดยใช้ 3 Terminals:

| Terminal       | หน้าที่                                                                                                                                                                | พฤติกรรมการสลับ                    | โฟลเดอร์ Export มาตรฐาน                                                                                                   |
| :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| **Terminal A** | 30 EDT Indicators (15 ตัว × M5 + 15 ตัว × M15 แบ่งเป็น 8 แท็บกราฟ XAUUSD: M5 4 แท็บ, M15 4 แท็บ) + ตัว Export ปฏิทินข่าว (Economic Calendar) + ตัว Export Symbol Specs | **สลับบทบาท (Active ↔ Standby)**  | `C:\MT5\MQL5\Files` เป็น Junction ชี้ไปโฟลเดอร์ข้อมูลจริงของ A ใต้ AppData (หัวข้อ 9.1) **ไม่เปลี่ยนชื่อเป็น** `C:\MT5-A` |
| **Terminal B** | เหมือน A ทุกประการ ทั้งตัว Indicator และค่า Input                                                                                                                      | **สลับบทบาท (Active ↔ Standby)**  | `C:\MT5-B\MQL5\Files` (Terminal แบบ Portable หัวข้อ 9.3)                                                                  |
| **Terminal S** | 8 × OHLCV Exporters (EURUSD, USDJPY, GBPUSD, AUDUSD, NZDUSD, USDCAD, USDCHF, XAUUSD)                                                                                   | **อยู่นิ่งถาวร (ห้ามสลับเด็ดขาด)** | `C:\MT5-S\MQL5\Files` **ยังไม่ได้สร้าง ณ 2026-11-10** ดูหัวข้อ 7 ปัญหาที่ 2                                               |

> **หัวใจสำคัญ:**
>
> - ตัวดูดข้อมูล (`MT5Collector`) จะอ่านข้อมูลจาก **โฟลเดอร์เดียวเท่านั้น** ที่กำหนดด้วยพารามิเตอร์ `--export-dir` **แต่ Service จริงไม่มีพารามิเตอร์นี้** (ตรวจบน VPS เมื่อ 2026-11-14: `AppParameters` มีแค่ `C:\Scripts\collector\export_collector_validator_v2.py`) Collector จึงใช้ค่าเริ่มต้นที่เขียนไว้ในสคริปต์ ซึ่งคือ Terminal A
> - การ **Promote (สลับระบบ)** คือการสั่งให้ `MT5Collector` สลับไปอ่านโฟลเดอร์ของตัว Standby แทน แล้วรีสตาร์ท Service: บน Service จริงคือ **เพิ่ม** `--export-dir C:\MT5-B\MQL5\Files` และการย้อนกลับคือ **ลบ** ออกอีกครั้ง
> - Service `DavinTradeCurrencyIndexEngine` จะชี้ตรงไปที่ **Terminal S** ตลอดเวลา และ **ไม่ต้องยุ่งเกี่ยวกับการสลับนี้**
> - **ชื่อ Terminal:** Gateway ตั้งชื่อ Terminal ตามชื่อโฟลเดอร์ที่มี `MQL5` อยู่ข้างใน: `C:\MT5\MQL5\Files` คือ `MT5`, `C:\MT5-B\MQL5\Files` คือ `MT5-B` ชื่อนี้คือ `terminal_id` ในทุก Cycle Manifest และ **การเปลี่ยนชื่อนี้คือ 1 ใน 3 สิ่งที่ Gateway นับว่าเป็นการ Promote** (หัวข้อ 10.1)
> - **Collector ต้องการไฟล์อะไรบ้าง:** ทุก Timeframe (M5 และ M15) ต้องมีไฟล์ Export ครบทั้ง 15 แหล่ง (ตารางในหัวข้อ 9.4) ขาดไฟล์เดียว Collector จะปฏิเสธทั้ง Cycle ("missing export files") ส่วนไฟล์ Statistic, ปฏิทินข่าว และ Symbol Specs เป็นแบบ Best-effort: ถ้าหาย มัน **หยุดเงียบ ๆ ไม่มี Error**

---

## 2. กฎเหล็ก 4 ข้อก่อนเริ่มงาน (Preconditions)

ห้ามดำเนินการสลับระบบเด็ดขาด หากยังไม่ได้ตรวจสอบครบทั้ง 4 ข้อนี้:

1. **Terminal ตัว Standby ต้องเปิดทำงานอยู่จริง (Hot Standby):**
   - โปรแกรม MT5 ต้องเปิดอยู่ กราฟกำลังวิ่ง มีการเชื่อมต่อโบรกเกอร์ปกติ ไม่ใช่แค่เปิดโปรแกรมทิ้งไว้เฉยๆ หรือปิดโปรแกรมอยู่
2. **ข้อมูลใน Standby สดใหม่จริง (ครบทั้ง 56 ไฟล์ ไม่ใช่แค่ไฟล์เดียว):**
   - รันเมนู **[6]** ของ `promote_terminal.bat` หรือ `python verify_terminal_exports.py --dir C:\MT5-B\MQL5\Files` โปรแกรมจะตรวจไฟล์ Indicator 30 ไฟล์ (15 แหล่ง × M5 และ M15), ไฟล์ `_Statistic.txt` 24 ไฟล์, `EconomicCalendar.txt` และ `SymbolSpecs_XAUUSD.txt` โดยไฟล์ Indicator แต่ละไฟล์ต้องอายุไม่เกิน 120 วินาที, แท่งล่าสุดต้องเป็นปัจจุบัน และไฟล์ OHLCV ต้องมีครบ 3,000 แท่ง
   - ผลลัพธ์ลงท้ายด้วย `RESULT: PASS` หรือ `RESULT: FAIL` **ห้าม Promote เมื่อเป็น FAIL** เพราะไฟล์ขาดหรือเก่าแค่ไฟล์เดียวก็ทำให้ Collector ปฏิเสธทุก Cycle หรือทำให้ปฏิทินข่าว/Symbol Specs หยุดเงียบ ๆ ได้
   - การตรวจแบบเก่า ("มีไฟล์ `.txt` ไฟล์ใดก็ได้อายุไม่เกิน 15 นาที") มองไม่เห็นไฟล์ที่ตายอยู่ 1 ไฟล์ท่ามกลางไฟล์สดอีก 55 ไฟล์ จึงถูกแทนที่แล้ว
3. **ตรวจสอบความสวยงามและความถูกต้องด้วยสายตาแล้ว:**
   - แอดมินต้องตรวจดูกราฟและเส้น Indicator บนหน้าจอ MT5 ของตัว Standby จนมั่นใจ 100% ว่าการจูนค่าถูกต้องและพร้อมขึ้น Production
4. **Terminal ตัว Active เดิมยังทำงานปกติสมบูรณ์:**
   - เพราะหลังการสลับ ตัวเดิมจะกลายเป็น **"เบาะรองรับสำหรับย้อนกลับ" (Rollback)** หากตัวเดิมพังอยู่แล้ว แล้วตัวใหม่เกิดมีปัญหา จะไม่เหลือตัวสำรองให้ถอยกลับ

---

## 3. ขั้นตอนการปฏิบัติงาน (Step-by-Step Operation)

### ขั้นตอนที่ 1: Remote Desktop เข้าสู่ Windows VPS

1. เปิดโปรแกรม **Remote Desktop Connection (mstsc)** บนคอมพิวเตอร์ของคุณ
2. ป้อน IP Address, Username และ Password เพื่อเข้าสู่ Windows VPS

---

### ขั้นตอนที่ 2: ปรับแต่ง Indicator บนตัว Standby

1. สลับไปที่หน้าต่าง MT5 ของตัว Standby (เช่น หากปัจจุบัน Active คือ A ให้ไปที่ MT5 ของ **Terminal B**)
2. ทำการปรับพารามิเตอร์ หรือเลื่อนตำแหน่ง Anchor ตามต้องการ
3. ตรวจสอบเส้น Indicator และสถิติบนกราฟจนพอใจ

---

### ขั้นตอนที่ 3: สลับระบบด้วยสคริปต์อัตโนมัติ (แนะนำ)

เพื่อป้องกันความผิดพลาดจากการพิมพ์คำสั่งด้วยมือ ให้ใช้สคริปต์ [`promote_terminal.bat`](./promote_terminal.bat):

**สคริปต์นี้ต้องรัน "บน VPS" เท่านั้น** เพราะมันเรียก `nssm` และอ่านค่า Service จาก Registry ของ VPS รันจากเครื่องคุณเองไม่ได้ (พาธ `D:\SaaS Project\...` ในเอกสารรุ่นก่อนคือพาธบนเครื่องพัฒนา ไม่ใช่บน VPS)

1. คัดลอก **ไฟล์ที่อยู่ข้างใน** โฟลเดอร์ `active-standby-terminal-operation-for-admin` (ไม่ใช่ตัวโฟลเดอร์) จากเครื่อง PC ของคุณไปไว้บน VPS ครั้งเดียว ผ่าน RDP ให้วาง **ตรง ๆ ใน `C:\Scripts\admin\`** เช่น `C:\Scripts\admin\promote_terminal.bat` เพราะคำสั่งใน runbook ใช้พาธเหล่านี้ ถ้ายังไม่มีโฟลเดอร์ `C:\Scripts\admin\` ให้สร้างก่อน อย่างน้อยต้องมี `promote_terminal.bat`, `switch_collector_terminal.py`, `verify_terminal_exports.py` และ `generate_frozen_preset.py` ส่วนไฟล์เทสต์รันบน VPS ไม่ได้ และไฟล์ runbook ไว้อ่านเท่านั้น ไฟล์ `.bat` จะหาเครื่องมือ Python จากโฟลเดอร์ของตัวเอง แก้ส่วน CONFIGURATION ด้านบนของ `.bat` เฉพาะเมื่อพาธบน VPS ต่างจากค่าเริ่มต้น (`DIR_TERMINAL_A` = `C:\MT5\MQL5\Files`, `DIR_TERMINAL_B` = `C:\MT5-B\MQL5\Files`, `PYTHON_EXE` = `C:\Python311\python.exe`)
2. คลิกขวาที่ไฟล์ **`promote_terminal.bat`** แล้วเลือก **"Run as administrator"**
3. หน้าจอจะอ่านค่าจาก Service จริงแล้วแสดงสถานะปัจจุบัน (ข้อความบนหน้าจอเป็นภาษาอังกฤษล้วนโดยตั้งใจ เพราะคอนโซลของ VPS แสดงภาษาไทย UTF-8 ไม่ได้) เช่น:

   ```text
   ============================================================================
           MT5 COLLECTOR ACTIVE / HOT-STANDBY PROMOTION TOOL (v2.29)
   ============================================================================

   [Current state]
     Service         : MT5Collector
     Reads exports   : C:\MT5\MQL5\Files
     Active terminal : A    gateway terminal_id: MT5

   ============================================================================
   Select an action:
     [1] Switch ingestion to Terminal A   C:\MT5\MQL5\Files
     [2] Switch ingestion to Terminal B   C:\MT5-B\MQL5\Files
     [3] Show the recent collector log
     [6] Check one terminal's export files            read-only
     [7] Compare Terminal B with Terminal A           read-only: bars and configuration
     --- Frozen baseline: do this BEFORE promoting ---
     [4] Generate frozen .set presets
     [5] Verify that a terminal reports FROZEN
     [0] Exit
   ============================================================================
   * Terminal A is active. To promote the standby, choose [2].
   ```

4. กด **`2`** (หรือ Terminal ปลายทาง) แล้วกด **Enter** ก่อนอื่นเครื่องมือจะแสดง **แผน (plan)**: ค่า `AppParameters` ปัจจุบันของ Service และสตริงใหม่ที่จะเขียน ต่างกันเฉพาะอาร์กิวเมนต์ `--export-dir` (บน Service จริงคือ **เพิ่ม** เมื่อสลับไป B และ **ลบ** ออกเมื่อกลับ A) ส่วนอื่นทุกตัวอักษรคงไว้ตามที่ Service จริงมีอยู่ **ขั้นนี้ยังไม่มีอะไรเปลี่ยน**
5. จากนั้นสคริปต์ทำ **Pre-flight Check 2 อย่าง**:
   - **Export check** (`verify_terminal_exports.py`): ตรวจครบทั้ง 56 ไฟล์ของ Terminal ปลายทาง ไฟล์ Indicator ทุกไฟล์อายุไม่เกิน 120 วินาที แท่งล่าสุดเป็นปัจจุบัน OHLCV ครบ 3,000 แท่ง Section ใหม่ในไฟล์ Statistic ปฏิทินข่าว และ Symbol Specs ถ้าไม่ผ่าน หน้าจอจะให้พิมพ์คำว่า **`FORCE`** แทน `Y` เพื่อกันการกดพลาดไปสลับเข้า Terminal ที่ยังไม่พร้อม
   - **Frozen-baseline check** (`generate_frozen_preset.py --verify`): เป็นข้อมูลประกอบเท่านั้น Terminal ที่ยังไม่ Frozen จะคำนวณเส้นใหม่และเขียนทับประวัติ ~3,000 แท่งต่อไป ซึ่งไม่เป็นไรสำหรับการซ้อม แต่ไม่ใช่สิ่งที่ดีไซน์ Frozen Baseline ต้องการบน Production
6. เมื่อถามยืนยัน ให้พิมพ์ **`Y`** (หรือ **`FORCE`**) แล้วกด **Enter** พิมพ์อย่างอื่น = ยกเลิกโดยไม่เปลี่ยนอะไร
7. สคริปต์จะทำการ (`switch_collector_terminal.py apply`):
   - บันทึก `AppParameters` ปัจจุบันลง `C:\Scripts\logs\promote_backups\MT5Collector_AppParameters_<เวลา>.json` และ **ไม่ทำต่อ** ถ้าบันทึกไม่ได้
   - สั่ง `nssm set MT5Collector AppParameters "<สตริงใหม่>"` แล้ว **อ่านค่ากลับจาก Registry** ถ้า Service ไม่ได้ถือค่าตรงตามที่ตั้งใจ จะหยุดทันที **โดยไม่ Restart**
   - Restart `MT5Collector` ยืนยันว่า Service เป็น `RUNNING` และพิมพ์คำสั่งสำหรับย้อนกลับแบบเป๊ะ ๆ ให้ copy ไปวางได้
   - แสดงท้ายไฟล์ Log (ดูหัวข้อ 4: Python logging เขียนลง **stderr**)

---

### วิธีสำรอง: สลับระบบด้วย Command Line (Manual Fallback)

ในกรณีที่ไม่ต้องการใช้สคริปต์ สามารถเปิด PowerShell ด้วยสิทธิ์ Administrator แล้วพิมพ์คำสั่งดังนี้:

1. ตรวจสอบคำสั่งเดิม:
   ```powershell
   nssm get MT5Collector AppParameters
   ```
   บน Service จริง (ตรวจเมื่อ 2026-11-14) จะพิมพ์แค่สคริปต์ `C:\Scripts\collector\export_collector_validator_v2.py` ไม่มีอาร์กิวเมนต์ใดเลย (`nssm get` พิมพ์เป็น UTF-16 เมื่อ Redirect ผลลัพธ์: ให้อ่านจากหน้าจอ หรือใช้ `python switch_collector_terminal.py status`)
2. สั่งเขียนกลับทั้งสตริง (`nssm set ... AppParameters` **แทนที่ทั้งค่า** จึงต้องพิมพ์อาร์กิวเมนต์ครบทุกตัว) **ให้ copy สตริงที่ได้จากข้อ 1 แล้วแก้เฉพาะอาร์กิวเมนต์ `--export-dir`** ห้ามพิมพ์จากความจำหรือจากตัวอย่าง เพราะพาธสคริปต์และอาร์กิวเมนต์อื่นต้องเป็นของ Service จริง สำหรับสตริงจริง ไป **B** (เพิ่มอาร์กิวเมนต์):
   ```powershell
   nssm set MT5Collector AppParameters "C:\Scripts\collector\export_collector_validator_v2.py --export-dir C:\MT5-B\MQL5\Files"
   ```
   และกลับ **A** (สตริงเดิม ไม่มีอาร์กิวเมนต์):
   ```powershell
   nssm set MT5Collector AppParameters "C:\Scripts\collector\export_collector_validator_v2.py"
   ```
   (เอกสารรุ่นก่อนใช้ `C:\Scripts\export_collector_validator_v2.py --export-dir ... --db ...` ซึ่งมาจากคำสั่งงานและไม่ได้มาจาก VPS: ไฟล์นั้น **ไม่มีอยู่จริง** Service จริงไม่มี `--export-dir`, `--db` และ `--timeframes` มันรันด้วยค่าเริ่มต้นที่เขียนไว้ในสคริปต์)
3. สั่ง Restart Service:
   ```powershell
   nssm restart MT5Collector
   ```

> [!CAUTION]
> **ห้ามรันไฟล์ `install_services.bat` เด็ดขาด!** เพราะไฟล์ Batch ดังกล่าวจะเขียนทับ Environment Variables ด้วยค่า Placeholder ซึ่งจะทำลายรหัสผ่านจริง (Credentials) ของ Push Worker และ Renderer บน Production

---

## 4. การตรวจสอบความถูกต้องหลังสลับ (Verification)

หลังจากกดสลับระบบแล้ว ให้สังเกต Log ของ Collector **Python `logging` เขียนลง stderr** ดังนั้นกับการตั้งค่า NSSM มาตรฐาน (`AppStderr` = `C:\Scripts\logs\collector.err.log`, `AppStdout` = `collector.log`) บรรทัดด้านล่างจะอยู่ในไฟล์ **`.err.log`** ไม่ใช่ `collector.log` เมนู **[3]** ของ `.bat` แสดงให้ทั้งสองไฟล์ ไม่ว่า Service จริงจะตั้งพาธ Log ไว้ที่ไหน (หรือสั่งเอง: `Get-Content C:\Scripts\logs\collector.err.log -Tail 30 -Wait`):

1. **เช็คบรรทัดเปิดตัว Service:**
   ต้องแสดงพาธใหม่ที่สลับไป เช่น:
   ```text
   🚀 Export collector v2 (v6 pipeline) — db=C:\Scripts\database\xauusd.db exports=C:\MT5-B\MQL5\Files tfs=['M5', 'M15']
   ```
2. **เช็ครอบการทำงาน (ภายใน 5 นาที):**
   จะต้องเห็นสัญลักษณ์บันทึกข้อมูลสำเร็จในรอบถัดไป:
   ```text
   📥 Cycle 10203 (M5, slot 1794321600, attempt 1): collecting
   ✅ Cycle 10203 validated — 3000 bars promoted
   ```

### สิ่งที่ผู้ใช้งานปลายทางจะเห็นบนหน้าเว็บ/แอป

- **ไม่มี Downtime:** ระบบไม่หยุดทำงาน ไม่มีหน้าจอขาว
- **การซิงค์ข้อมูลย้อนหลัง (Progressive Repaint):**
  - การ Promote ทำให้ `promote_cycle` เขียนทับทั้งหน้าต่าง ~3,000 แท่ง (และตั้ง `synced_at` เป็น NULL) แล้ว Push Worker ต้องส่งใหม่หมด
  - **ความเร็วในการซิงค์ยังไม่เคยวัดจริง** ค่าประมาณตอนออกแบบคือรอบละ 500 แถว / 30 วินาที = **5–6 นาที** แต่ Push Worker ตัวจริงส่งทีละแถวด้วย HTTP POST (ผลวัด Stage B2 เมื่อ 2026-11-10: มัธยฐาน 273 วินาทีจาก slot ถึง READY เทียบกับเกณฑ์ ADR-012 ที่ 120 วินาที) และทุก Cycle ยัง re-queue ทั้งหน้าต่างอีกรอบ หน้าต่างจึงอาจ "ปนกัน" ได้ **นานหลายชั่วโมง และจากการจำลองของ session B อาจนานเป็นวัน** ดูหัวข้อ 10.1
  - **แท่งใหม่ล่าสุดไปก่อน:** ตั้งแต่ Push Worker รุ่น Stack D (build step 2 ส่วนที่ 3) ทุก Cycle จะส่ง M5 ล่าสุด 288 แท่ง, M15 ล่าสุด 96 แท่ง และแถวล่าสุดของแต่ละ Timeframe **ก่อน** แล้วส่ง Manifest แล้วจึงส่งส่วนที่เหลือเรียงจากเก่าไปใหม่ หลัง Promote แท่งที่ Sensor อ่านจึงเปลี่ยนก่อน ส่วนแท่งเก่ากว่าจะทยอยตามหลัง

---

## 5. กฎเหล็กหลังสลับระบบ (Standby Discipline Rule)

> [!IMPORTANT]
> **ห้ามเข้าไปปรับแต่งหรือปิด Terminal ตัวที่เพิ่งถูกปลดระวางทันที!**

- เมื่อสลับไปใช้ Terminal B แล้ว **Terminal A จะกลายเป็น Standby ตัวใหม่ทันที**
- แอดมินต้องปล่อยให้ Terminal A รันนิ่งๆ ค้างไว้ก่อนอย่างน้อย **15–30 นาที** หรือจนกว่าจะมั่นใจว่า Terminal B ทำงานบน Production ได้อย่างสมบูรณ์ ไร้ข้อผิดพลาด
- เพราะ Terminal A คือ **"ทางรอดเดียวในการ Rollback"** หากคุณเข้าไปแก้ค่าใน A ทันที แล้ว B เกิดมีปัญหา คุณจะไม่เหลือข้อมูลเดิมให้ถอยกลับ

---

## 6. ขั้นตอนการย้อนกลับฉุกเฉิน (Rollback Procedure)

หากพบว่า Terminal ใหม่มีปัญหา (เช่น Indicator คำนวณเพี้ยน หรือเกิดข้อผิดพลาด):

1. เปิดสคริปต์ **`promote_terminal.bat`** (Run as Administrator)
2. สคริปต์จะตรวจพบว่าปัจจุบัน Active คือ Terminal B และแนะนำให้เลือก **[1] สลับไป Terminal A**
3. กด **`1`** และพิมพ์ **`Y`** เพื่อยืนยัน
4. ระบบจะสั่งให้ `MT5Collector` สลับกลับมาอ่าน `C:\MT5\MQL5\Files` (ลบอาร์กิวเมนต์ `--export-dir` ออก สตริงจึงกลับเป็นของเดิม) และรีสตาร์ท (ทำเองได้เทียบเท่า: `python switch_collector_terminal.py apply --to A` หรือคืนสตริงที่บันทึกไว้ใน `C:\Scripts\logs\promote_backups\` ซึ่งตอนสลับสคริปต์พิมพ์เป็นคำสั่ง `nssm set` พร้อมวางไว้ให้แล้ว)

_(หมายเหตุสำคัญ: **การ Rollback คือการ Promote อีกครั้ง ไม่ใช่การ "กู้คืน"** ชื่อ Terminal เปลี่ยนอีกรอบ Gateway จึงบันทึกเหตุการณ์ `PROMOTE` ครั้งที่สอง และถือว่าหน้าต่างข้อมูลปนกันอีกครั้งจนกว่าจะส่งใหม่ครบ (หัวข้อ 10.1) ค่าที่กราฟเคยแสดงระหว่างสองการสลับนั้นไม่ถูกเก็บไว้ที่ไหนเลย)_

---

## 7. การแก้ไขปัญหาที่พบบ่อย (Troubleshooting & Gotchas)

### ปัญหาที่ 1: Log ขึ้นแจ้งเตือน Stale Export Directory

```text
newest bar <ts> is <n>s behind cycle slot <ts> (max 600s) — stale export directory
⛔ Cycle slot <ts> (M5) gave up after 3 attempts
```

- **สาเหตุ:** Terminal ปลายทางปิดอยู่ (Cold Standby) หรือ Indicator ใน MT5 ไม่ได้ทำงาน ทำให้ไฟล์ `.txt` ไม่อัปเดต
- **วิธีแก้:** สั่ง **Rollback กลับไป Terminal เดิมทันที** จากนั้นค่อยเข้าไปเปิดโปรแกรม MT5 ปลายทาง ตรวจสอบการเชื่อมต่ออินเทอร์เน็ตของ MT5 และตรวจสอบว่า EA/Indicator กำลังทำงานอยู่

### ปัญหาที่ 2: วิดเจ็ต Currency & Gold Index ไม่ขยับ หรือหน้าจอว่างเปล่า

- **สาเหตุ:** มีการไปแก้ไขพาธของ `CGI_EXPORT_DIR` ให้ชี้ไปที่ A หรือ B แทนที่จะเป็น S
- **วิธีแก้:** ตรวจสอบ Service `DavinTradeCurrencyIndexEngine` ต้องชี้ไปที่ Terminal S (`C:\MT5-S\MQL5\Files`) เสมอ
- **Terminal S ยังไม่มีอยู่จริง (2026-11-10)** จนกว่าจะสร้าง Engine ตัวนี้จะอ่านโฟลเดอร์ตามค่า `CGI_EXPORT_DIR` ซึ่ง `install_currency_gold_index_engine_service.bat` ตั้งไว้ที่ `C:\MT5\MQL5\Files` หรือก็คือของ Terminal A ให้ตรวจก่อนสร้างอะไรทั้งสิ้น และให้พิมพ์ **เฉพาะตัวแปรนั้นตัวเดียว** เพราะสภาพแวดล้อมของ Service ยังมี API Key และ URL ของ Gateway อยู่ด้วย ห้ามรัน `reg query ... /v AppEnvironmentExtra` เปล่า ๆ ในที่ที่ผลลัพธ์อาจถูก paste, แชร์ หรือแคปหน้าจอ (คำสั่งอยู่ในหัวข้อ 9.1) ถ้าชี้ที่ A แปลว่ากราฟ OHLCV ของเลน Currency Index อยู่บน A ให้ปล่อยไว้ที่เดิม และ **ห้าม copy ไปไว้บน B** (B มีเฉพาะส่วนที่สลับบทบาท หัวข้อ 9.4 ถ้าโคลนแล้วติดมา ให้ปิดกราฟพวกนั้นใน B ตามหัวข้อ 9.3) หลัง Promote กราฟพวกนั้นจะอยู่บน A ที่ถูกลดบทบาท ซึ่งทำงานต่อได้ตราบใดที่ A ยังเปิดอยู่ การสร้าง S เป็นงานแยกต่างหาก ไม่ใช่ส่วนของ Stage B3 **ตรวจบน VPS เมื่อ 2026-11-11: ไม่พบ Service `DavinTradeCurrencyIndexEngine` และโฟลเดอร์ของ A ไม่มีไฟล์ OHLCV ของคู่เงินใดเลย เลนนี้จึงยังไม่ได้ใช้งานจริง ไม่มีอะไรต้องปกป้องในตอนนี้**

### ปัญหาที่ 3: ปฏิทินข่าวสาร (Economic Calendar) หยุดอัปเดต

- **สาเหตุ:** ลืมแนบสคริปต์ `EconomicCalendarExport_v2_29.mq5` ใน Terminal ตัวใดตัวหนึ่ง
- **วิธีแก้:** ทั้ง Terminal A และ Terminal B ต้องมีไฟล์ปฏิทินข่าวสารแนบอยู่ทั้งคู่ เพราะค่า Input ทั้ง 5 ตัวใช้ค่าเริ่มต้นได้เหมือนกันทั้งสองตัว ให้เปิดแนบไว้ทั้งสองตัวถาวร
- **พบเมื่อ 2026-11-11 บน Terminal A เอง (ผู้ดูแลยืนยันแล้ว): EA ถูกถอดออกจากกราฟด้วยมือ** จึงไม่มีอะไรทำให้ `EconomicCalendar.txt` อัปเดต (ไฟล์เก่า 9.8 วัน เขียนครั้งสุดท้าย 2026-11-01 03:59 UTC) **ให้แนบกลับตอนที่ XAUUSD ปิดตลาด** เพื่อไม่ให้แตะ A ขณะมี Cycle สดกำลังรัน Collector จะอ่านไฟล์ใหม่ครั้งแรกใน Cycle แรกหลังตลาดเปิด (ตลาดปิดมันข้ามทุก Cycle) แล้วเพิ่มข่าวที่ยังไม่เคยเห็นหลายร้อยรายการ และ Push Worker ส่งเป็นชุดละ 120 รายการต่อจากราคาของ Cycle นั้น เกิดครั้งเดียวตอนเปิดตลาดครั้งแรก ขั้นตอน: File → New Chart → XAUUSD แล้วตั้ง Period เป็น H1 เพื่อไม่ให้ปนกับ 8 แท็บ Indicator; เปิด Navigator (Ctrl+N) → Expert Advisors แล้วลาก `EconomicCalendarExport_v2_29` ไปวางบนกราฟใหม่; ปล่อยค่า Input ทุกตัวเป็นค่าเริ่มต้น (900 วินาที, ย้อนหลัง 2 วัน, ล่วงหน้า 14 วัน, ทุกสกุลเงิน, `EconomicCalendar.txt`) ปุ่ม Algo Trading ต้องเป็นสีเขียว และกราฟต้องมีไอคอนของ EA แท็บ Experts ควรขึ้น `EconomicCalendarExport: started, every 900s, window -2d/+14d, out=EconomicCalendar.txt` ตามด้วย `events written` ถ้าขึ้น `terminal not connected` ให้รอรอบถัดไปอีก 15 นาที จากนั้น File → Profiles → Save As ใช้ชื่อ Profile เดิม เพื่อให้กราฟอยู่รอดเมื่อรีสตาร์ต แล้วรัน `verify_terminal_exports.py --dir C:\MT5\MQL5\Files` บรรทัด `calendar` ต้องเป็น PASS บน A ให้ทำเรื่องนี้ **ก่อน** โคลนไป B (หัวข้อ 9.3) เพื่อให้ B ได้กราฟนี้ไปด้วย ค่าย้อนหลังเริ่มต้นคือ 2 วัน ตัวเลข `actual` ของข่าวที่ออกในช่วงที่ EA ถูกถอดจึงไม่ถูกเก็บ ฝั่ง Product อ่านเฉพาะข่าวล่วงหน้า จึงไม่ต้องปรับ Input
- **สาเหตุที่ต้องตรวจบน Terminal ใดก็ได้** ในทุกกรณีด้านล่าง EA จะปล่อยไฟล์เดิมไว้และบอกเฉพาะใน **Experts log** จึงเงียบทุกที่อื่น: EA ไม่ได้แนบหรือไม่ได้รัน; Terminal ไม่ได้เชื่อมต่อ; `CalendarValueHistory` ล้มเหลวหรือคืนเหตุการณ์ 0 รายการ; การเปลี่ยนชื่อไฟล์ชั่วคราวล้มเหลว บน VPS เครื่องนี้ `C:\MT5\MQL5\Logs` ไม่มี log หลัง 2026-09-11 (ตรวจเมื่อ 2026-11-11) ให้ดูที่ **แท็บ Experts ของ Terminal ที่กำลังรัน** (View → Toolbox → Experts) และถ้ามี log ให้ดู `C:\MT5\MQL5\Logs\<วันที่>.log` หาบรรทัดที่ขึ้นต้นด้วย `EconomicCalendarExport:` (`started, every 900s`, `events written`, `terminal not connected`, `CalendarValueHistory failed err=`, `0 events in window; previous export left intact`, `rename failed`) และดูบนกราฟว่ามีไอคอนของ EA หรือไม่ `verify_terminal_exports.py` รายงานเรื่องนี้เป็นบรรทัด `calendar` และ FAIL เมื่อไฟล์เก่ากว่า 1,800 วินาที

### ปัญหาที่ 4: ตัวเลขของโบรกเกอร์ (Symbol Specs) หยุดอัปเดต

- **สาเหตุ:** ลืมแนบ `SymbolSpecsExport_v2_29.mq5` ใน Terminal ตัวใดตัวหนึ่ง หรือเพิ่งแนบได้ไม่ถึง ~30 นาที ตัวนี้ **ไม่เขียนอะไรเลยจนกว่าจะเก็บตัวอย่าง Spread ได้ 30 ตัว** (ตัวละ 1 นาที) ขณะที่ราคายังวิ่งอยู่ จึงอุ่นเครื่องไม่ได้ตอนตลาดปิด `stage_symbol_specs()` คืนค่า `'NO_FILE'` เมื่อไม่มีไฟล์ `SymbolSpecs_XAUUSD.txt` โดยออกแบบไว้ จึงไม่มี Error ตัวเลขเพียงแค่เก่าลงเรื่อย ๆ และ Report 2 จะเลิกถูกเสนอเมื่อแถวล่าสุดเก่ากว่า 1 สัปดาห์
- **วิธีแก้:** แนบไว้บนกราฟ XAUUSD ของ **ทั้งสอง** Terminal ให้เร็ว ขณะตลาดเปิด `verify_terminal_exports.py` รายงานบรรทัด `symbol specs` และให้ FAIL เมื่อไฟล์ไม่มีหรือเก่ากว่า 600 วินาที

---

## 8. Frozen Baseline และ Centroid Watchdog (เพิ่มเมื่อ 2026-09-18)

มีการเปลี่ยนแปลง 2 เรื่องจากขั้นตอนด้านบน ทั้งคู่ **ยังไม่มีผลจนกว่าจะเปิดใช้งานเอง** —
ถ้าปล่อย `InpProjectionMode` ไว้ที่ค่าเริ่มต้น ทุกอย่างในหัวข้อ 1–7 จะทำงานเหมือนเดิมทุกประการ

### 8.1 เปลี่ยนอะไร และทำไมถึงควรใช้

**ก่อนหน้านี้** Terminal ที่เป็น ACTIVE จะคำนวณเส้น Centroid Regression ใหม่ทุกแท่ง
และการคำนวณแต่ละรอบจะ **เขียนทับ** ค่า `Base_FL`, `UOEDT`, `LOEDT` ของแท่งย้อนหลัง
ประมาณ 3,000 แท่ง ผลคือผู้ใช้เห็นกราฟขยับเปลี่ยนรูปเองโดยไม่มีการแจ้ง และข้อมูลย้อนหลัง
ที่เก็บไว้ก็ไม่ตรงกับสิ่งที่ผู้ใช้เห็นจริงในตอนนั้น อีกทั้งผู้ดูแลต้องนั่งเฝ้าหน้าจอ MetaTrader
เองเพื่อดูว่ามี Centroid ใหม่กำลังก่อตัวหรือยัง

**หลังจากนี้** Terminal ที่เป็น ACTIVE จะ "ลากเส้นที่อนุมัติแล้ว" ต่อไปข้างหน้าเป็นเส้นตรง
และ **หยุดคำนวณอดีตทั้งหมด** ส่วนบริการเบื้องหลังจะคอยเฝ้า Terminal ที่เป็น STANDBY
แล้วแจ้งเตือนครั้งเดียวเมื่อมี Centroid ใหม่ก่อตัวและนิ่งแล้วจริง ๆ

สิ่งที่ยังคำนวณสด ๆ บน Terminal ACTIVE: แท่งเทียน, SSA, จุดตัด SSA (ลูกศร 171),
Fractal 108/119, ZigZag และ Z-Score Candle — **หยุดเฉพาะ "ช่องเส้น" (channel) เท่านั้น**

### 8.2 ขั้นตอนการสลับระบบแบบมี Freeze

ลำดับด้านล่างถูกบังคับโดย `promote_terminal.bat` ซึ่งตอนนี้จะไม่ยอมสลับระบบเงียบ ๆ
ไปยัง Terminal ที่ยังไม่ได้อยู่ในโหมด FROZEN

| ขั้น | ทำที่ไหน                             | ทำอะไร                                                         |
| :--- | :----------------------------------- | :------------------------------------------------------------- |
| 1    | `promote_terminal.bat` → **[4]**     | สร้างไฟล์ `*_FROZEN.set` จาก Terminal ที่กำลังจะ Promote       |
| 2    | **MetaTrader (ทำด้วยมือ)**           | โหลด Preset เข้าไปในแต่ละ Indicator                            |
| 3    | `promote_terminal.bat` → **[5]**     | ตรวจสอบว่า Terminal รายงานโหมด `FROZEN` จริง                   |
| 4    | `promote_terminal.bat` → **[1]/[2]** | สลับ Collector มาที่ Terminal นี้ (ขั้นตอนเดิมในหัวข้อ 3)      |
| 5    | **MetaTrader (ทำด้วยมือ)**           | โหลด `DAVINTRADE_DYNAMIC.set` เข้า Terminal ที่เพิ่งถูกลดบทบาท |

**ขั้นที่ 2 ทำอัตโนมัติไม่ได้ และถ้าใครบอกว่าทำได้ ให้สงสัยไว้ก่อน** เพราะ MetaTrader
ไม่เปิดช่องให้โปรแกรมภายนอกแก้ค่า Input ของ Indicator ที่กำลังรันอยู่ สำหรับ Indicator
Centroid ทั้ง 7 ตัวบนกราฟ ให้ทำดังนี้:

> คลิกขวาที่ Indicator → **Properties** → แท็บ **Inputs** → **Load** →
> เลือกไฟล์ `*_FROZEN.set` ที่ตรงกันจาก `C:\Scripts\presets` → **OK**

**ห้ามข้ามขั้นที่ 3 เด็ดขาด** เพราะการโหลด Preset 7 ตัว × 2 Timeframe = 14 ครั้ง
และการ "ลืมไปตัวหนึ่ง" คือความผิดพลาดที่มีโอกาสเกิดมากที่สุดในงานนี้ Indicator ที่ถูกลืม
จะไม่แสดงอาการผิดปกติใด ๆ — มันแค่คำนวณใหม่และเขียนทับอดีตต่อไปเงียบ ๆ
ขั้นที่ 3 จะบอกว่า `ALL FROZEN` หรือระบุชัดว่าตัวไหนยังไม่ผ่าน

**ขั้นที่ 5 ก็สำคัญ** เพราะ Terminal ที่เพิ่งถูกลดบทบาทคือ Hot Standby ตัวใหม่
หน้าที่ของมันคือไปตามหา Centroid รอบถัดไป ถ้าปล่อยให้ Freeze ไว้ มันจะไม่มีวันหาเจอ

### 8.3 Centroid Watchdog

ติดตั้งครั้งเดียวด้วย `install_centroid_watchdog_service.bat` โปรแกรมนี้ **อ่านไฟล์
`.txt` อย่างเดียว** และส่ง Webhook เท่านั้น ไม่แตะฐานข้อมูล และไม่มีทางกระทบการเก็บข้อมูล

**ตอนเริ่มทำงานครั้งแรกจะขึ้นข้อความ "seeded" 14 บรรทัด และไม่ส่งการแจ้งเตือนใด ๆ
นี่คือพฤติกรรมที่ถูกต้อง** เพราะ Centroid ที่อยู่บนจอคุณอยู่แล้วไม่ใช่เรื่องใหม่
ถ้าไม่มีขั้นตอนนี้ ทุกครั้งที่ Restart Service มันจะแจ้งเตือนของเก่าว่าเป็นของใหม่

**การแจ้งเตือนหมายความว่าอะไร** — มี Centroid ที่ไม่เคยมีมาก่อนปรากฏบน Standby
และอยู่รอดต่อเนื่องครบ 2 แท่งที่ปิดแล้ว โดยมีจุดในคลัสเตอร์อย่างน้อย 6 จุด
ในข้อความจะบอกด้วยว่าเส้นใหม่ต่างจากเส้นที่คุณอนุมัติไว้มากแค่ไหน (ความชัน, R²,
ความกว้างช่อง) นั่นคือสัญญาณให้ไปดูกราฟ Standby แล้วตัดสินใจ — **ไม่ใช่คำสั่งให้ Promote**

**การแจ้งเตือนอีก 2 แบบที่ไม่เกี่ยวกับ Centroid:**

- _"Standby MT5 terminal is not exporting"_ — Standby ดับ หรือกราฟหลุด
  การเฝ้า Centroid จะตาบอดจนกว่าจะแก้ การแจ้งเตือนนี้มีอยู่เพราะไฟล์ Export ที่ค้างอยู่
  **หน้าตาเหมือนกับตลาดที่เงียบและไม่มี Centroid ใหม่ทุกประการ**
- ไม่มีการแจ้งเตือนเลยหลายวัน — เป็นเรื่องปกติ ตลาดไม่ได้เปลี่ยน Regime บ่อย

**Centroid ที่เก่าเป็นวันก็ไม่ใช่ข่าวใหม่เช่นกัน** ระหว่าง 18–20 พ.ย. 2026 Watchdog แบบ
Log-only เขียนการแจ้งเตือน 8, 37 และ 3 ครั้ง และส่วนใหญ่เป็น Centroid ที่เก่า 2.6–38 วัน
โดยความชันเปลี่ยน 0.0 % (น่าจะเพราะค่าสุดขั้วใหม่ในหน้าต่างทำให้คลัสเตอร์จัดกลุ่มใหม่
จุดศูนย์กลางของ Centroid เก่าจึงขยับเกินเกณฑ์ 1 แท่ง) ตั้งแต่เวอร์ชัน `d2d78f762cf0`
(อนุมัติ 2026-11-23 วันที่เริ่มใช้บน VPS บันทึกไว้ใน
`docs/handoffs/2026-11-20-centroid-watchdog-recency-filter.md`) Centroid ที่เก่ากว่าแท่งสด
ของ Standby เกิน `WATCHDOG_MAX_CENTROID_AGE_HOURS` ชั่วโมง (ค่าเริ่มต้น **48**)
จะถูกบันทึกเป็น "รู้จักแล้ว" และไม่แจ้งเตือน `0` คือปิดตัวกรอง (กลับไปทำงานแบบเดิม)
ค่าที่อ่านไม่ได้จะใช้ 48 บรรทัดเริ่มต้นจะขึ้น `Centroid age limit: 48 h` และรอบที่กรอง
ของเก่าจะ Log ว่า `N centroid(s) older than 48 h filed as known, not tracked`
ถ้าต้องการเปลี่ยนค่า ให้เพิ่ม `WATCHDOG_MAX_CENTROID_AGE_HOURS=<ชั่วโมง>` ใน
`AppEnvironmentExtra` (มัน **แทนที่ค่าทั้งชุด** ต้องพิมพ์ตัวแปรอื่นให้ครบ ดูกล่องด้านล่าง)
แล้ว Restart Service ส่วน Centroid ใหม่ (อายุไม่ถึง 48 ชม.) ที่จุดศูนย์กลางขยับเกิน 1 แท่ง
ยังอาจถูกแจ้งเตือนได้

> ⚠ **ทุกครั้งที่ Promote ต้องสลับพาธทั้งสองของ Watchdog ด้วย** ไม่เช่นนั้นมันจะเฝ้า
> Terminal ที่ตอนนี้ถูก Freeze ไปแล้ว และจะไม่แจ้งเตือนอีกเลย — แบบเงียบ ๆ
> เพราะ Terminal ที่ Freeze จะรายงาน Centroid = 0 ซึ่งดูเหมือนตลาดเงียบ
>
> ```bat
> nssm set DavinTradeCentroidWatchdog AppEnvironmentExtra WATCHDOG_STANDBY_DIR=C:\MT5\MQL5\Files WATCHDOG_ACTIVE_DIR=C:\MT5-B\MQL5\Files WATCHDOG_STATE_PATH=C:\Scripts\database\centroid_watchdog_state.json WATCHDOG_LOG_DIR=C:\Scripts\logs ADMIN_ALERT_WEBHOOK_URL=... ADMIN_ALERT_WEBHOOK_FORMAT=generic ADMIN_ALERT_TELEGRAM_CHAT_ID=
> nssm restart DavinTradeCentroidWatchdog
> ```
>
> `AppEnvironmentExtra` จะ **แทนที่ค่าทั้งชุด** ดังนั้นต้องพิมพ์ตัวแปรให้ครบทุกตัว
> ไม่ใช่เฉพาะ 2 ตัวที่เปลี่ยน

### 8.4 การแก้ปัญหา

| อาการ                                      | สาเหตุ                                                         | วิธีแก้                                                              |
| :----------------------------------------- | :------------------------------------------------------------- | :------------------------------------------------------------------- |
| `[4]` ขึ้น _"pre-upgrade .ex5"_            | ยังไม่ได้ Compile Indicator ทั้ง 7 ตัวจาก Source ปี 2026-09-18 | Compile ใน MetaEditor แล้วแนบกราฟใหม่                                |
| `[4]` ปฏิเสธ: _"anchor price is empty"_    | Indicator ยังหาเส้นไม่ได้ (Centroid ไม่พอ)                     | รอ หรือตรวจการตั้งค่า Clustering บนกราฟนั้น                          |
| `[4]` ปฏิเสธ: _"LOEDT offset is positive"_ | รูปทรงช่องกลับหัว                                              | **ห้าม Override** ให้ไปตรวจกราฟ นี่คือความผิดพลาดจริง                |
| `[4]` ปฏิเสธ: _"export is N min old"_      | Terminal นั้นไม่ได้รันอยู่                                     | เปิด Terminal แนบกราฟ แล้วรอ Export 1 รอบ                            |
| `[5]` ขึ้น `PROBLEM ... preset NOT loaded` | มี Preset บางตัวยังไม่ได้โหลด                                  | ทำขั้นที่ 2 ซ้ำเฉพาะตัวที่ถูกระบุชื่อ                                |
| Indicator ไม่ยอมเริ่มหลังโหลด Preset       | `OnInit` ปฏิเสธค่าที่ใส่มา                                     | อ่านแท็บ Experts — ข้อความจะระบุชื่อ Input ที่ผิดชัดเจน              |
| กราฟไม่มีช่องเส้นเลยในโหมด Frozen          | จุด Anchor เก่ากว่าประวัติที่โหลดไว้                           | เลื่อนกราฟย้อนหลังให้โหลดข้อมูลเพิ่ม หรือสร้าง Anchor ใหม่ด้วย `[4]` |
| ช่องเส้นเป็นเส้นตรงที่ไม่สนใจราคาเลย       | **นั่นคือสิ่งที่โหมด Frozen ทำ**                               | ไม่ต้องแก้ มันจะเปลี่ยนก็ต่อเมื่อคุณ Promote ใหม่เท่านั้น            |
| Watchdog ไม่แจ้งเตือนเลย                   | เฝ้าผิดโฟลเดอร์หลัง Promote                                    | ดูคำเตือนในข้อ 8.3                                                   |

### 8.5 สิ่งที่ยังไม่ได้พิสูจน์

ทุกอย่างในหัวข้อนี้ผ่านการทดสอบด้วยข้อมูลสังเคราะห์เท่านั้น **ยังไม่เคยทดสอบกับ
MT5 Terminal จริง** การ Promote พร้อม Freeze ครั้งแรกควรซ้อมในช่วงตลาดปิด
และยืนยันว่าเส้นทาง Rollback ในหัวข้อ 6 ใช้งานได้จริงก่อนที่จะต้องใช้จริง
หากพบพฤติกรรมที่ต่างจากเอกสารนี้ ให้รายงานกลับ อย่าหาทางเลี่ยงเอาเอง

### 8.6 Frozen mode กับ Stage B3 (เพิ่มเมื่อ 2026-11-10)

ระหว่างที่ Stage B3 (เก็บข้อมูล Shadow สดต่อเนื่อง 5 วันทำการ) กำลังรัน **ห้าม Freeze, Unfreeze หรือปรับจูน Terminal ที่เป็น ACTIVE** เพราะ Gateway ถือว่าการเปลี่ยนโหมด Projection ของแหล่งข้อมูลใด ๆ หรือการเปลี่ยน Input ที่เป็นค่าจูนหรือค่า `Frozen *` (ซึ่งเป็นส่วนหนึ่งของ `config_hash`) คือ PROMOTE เช่นเดียวกับการเปลี่ยน Terminal (`railway-gateway/src/cycle/retuning.ts` กฎข้อ 1) แล้วจะทำเครื่องหมาย Cycle เป็น RETUNING

แต่ขั้นที่ 1–3 ของหัวข้อ 8.2 **ซ้อมบน Standby ได้โดยไม่กระทบ Production เลย** เพราะ Collector ไม่อ่าน Standby: สร้าง Preset จาก B, โหลดเข้า Indicator 14 ตัวของ B, เช็กว่าเมนู [5] ขึ้น `ALL FROZEN`, แล้วโหลด `DAVINTRADE_DYNAMIC.set` กลับเข้า 14 ตัวเดิมเพื่อให้ B กลับไปทำหน้าที่ตามหา Regime ถัดไป รายละเอียดอยู่ในหัวข้อ 9.8 รวมทั้งสิ่งเดียวที่ยังไม่มีใครเคยลอง: MetaTrader โหลดไฟล์ `.set` เหล่านี้ได้จริงหรือไม่

---

## 9. สร้าง Terminal B (Hot Standby) ระหว่างที่ Stage B3 กำลังรัน

> **สถานะ 2026-11-14:** สร้างและตรวจ B บน VPS จริงเมื่อ 2026-11-14 ตอนตลาดปิด: B อยู่ที่ `C:\MT5-B` ผ่านตัวตรวจ (58 จาก 59 ข้อ ขาดแค่ `symbol specs` ซึ่งต้องใช้ราคาสด) และผ่าน Parity ทั้งสองข้อ แล้วปิด B ไว้ หัวข้อนี้ออกแบบให้ **ไม่มีขั้นตอนใดไปแตะ Pipeline ที่ B3 กำลังวัดอยู่** และสิ่งเดียวที่อาจกระทบได้คือ CPU ของ VPS ถูกแย่ง ซึ่งมี "ตัวคานารี" (Canary) คอยเฝ้าและมีกฎยกเลิก **หัวข้อ 9.1 และ 9.3 ถูกเขียนใหม่เมื่อ 2026-11-14 ให้ตรงกับโครงสร้างจริง: Terminal A ไม่ใช่ Portable Install** การรัน Collector บนฐานข้อมูลชั่วคราว (9.5 ข้อ 3) และการเปิด B อัตโนมัติหลัง Reboot (9.8) ยังไม่ได้ทำ

### 9.0 กฎของงานนี้

1. **ห้ามแตะ Indicator ของ Terminal A** การเปลี่ยนชื่อ Terminal, `config_hash` ของแหล่งใดแหล่งหนึ่ง หรือโหมด Projection ของแหล่งใดแหล่งหนึ่ง ถือเป็น PROMOTE (หัวข้อ 10.1) ดังนั้นระหว่าง B3: ห้ามแนบ/ถอด/ปรับค่า Indicator บน A, ห้ามโหลดไฟล์ `.set` เข้า A, ห้ามเลื่อน Anchor บน A, ห้าม Freeze A ตัว Export ปฏิทินข่าวเป็น Expert Advisor ไม่ใช่ Indicator: การแนบกลับบนกราฟใหม่ของ A (หัวข้อ 7 ปัญหาที่ 3) ไม่เปลี่ยนสามอย่างข้างต้นและไม่ถือเป็น PROMOTE
2. **ไม่มีอะไรอ่าน B** Collector อ่านโฟลเดอร์เดียว ไฟล์ของ B ถูกเมินจนกว่าจะ Promote การสร้าง B จึงเปลี่ยนค่าที่เก็บอยู่ไม่ได้แม้แต่ค่าเดียว
3. **ห้ามรัน `install_services.bat` ซ้ำ** (มันเขียนทับ Credentials จริงของ Service) และ **ห้ามเปลี่ยนชื่อ `C:\MT5`** เพราะมันกำลังรันอยู่และ Service ทุกตัวชี้ที่นั่น
4. **B มีเฉพาะส่วนที่สลับบทบาท** (หัวข้อ 9.4) ห้ามให้มีกราฟ OHLCV ของ Currency Index ถ้าโคลนแล้วติดมา ให้ปิดกราฟพวกนั้นใน B (หัวข้อ 9.3)
5. ถ้ากฎยกเลิกในหัวข้อ 9.7 ทำงาน ให้ปิด B ก่อน แล้วค่อยหาสาเหตุ การปิด B ไม่มีทางทำร้าย A

### 9.1 ก่อนเริ่ม: ตรวจแบบอ่านอย่างเดียวบน VPS (ประมาณ 10 นาที)

**ทรัพยากรที่เหลือ** Terminal A รัน Clustering ของ Centroid 14 ชุดทุกนาที (7 ตัว × 2 Timeframe ทำทุกครั้งที่เปลี่ยนนาที) และ Terminal ตัวที่สองจะเพิ่มอีกเท่าตัว ยังไม่มีใครวัดบน VPS เครื่องนี้ จึงต้องดูก่อน:

```powershell
Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores, NumberOfLogicalProcessors
Get-CimInstance Win32_OperatingSystem | Select-Object @{n='FreeGB';e={[math]::Round($_.FreePhysicalMemory/1MB,1)}}, @{n='TotalGB';e={[math]::Round($_.TotalVisibleMemorySize/1MB,1)}}
Get-Process terminal64 | Select-Object Id, @{n='CPU_s';e={[int]$_.CPU}}, @{n='WS_MB';e={[int]($_.WorkingSet64/1MB)}}, Path
```

RAM ว่างควรมากกว่า Working Set ของ A อย่างสบาย ๆ (หลักคร่าว ๆ: ค่าของ A + 1 GB) และ CPU ต้องไม่ชนเพดานอยู่แล้ว ถ้าไม่ผ่านให้หยุดแล้วแจ้ง Advisor อย่าสร้าง B บนเครื่องที่ไม่มีที่ว่าง

จากนั้นให้วัดโหลดจริง ไม่ใช่แค่ขนาดเครื่อง เริ่มรันบล็อกด้านล่างประมาณ 2 นาทีก่อนนาที :00, :15, :30 หรือ :45 (นาฬิกาบน VPS คือ UTC) เพื่อให้ช่วง 5 นาทีคร่อมรอบ 15 นาที บล็อกนี้อ่านเฉพาะ Counter:

```powershell
Get-Process terminal64 | ForEach-Object { 'MT5 pid {0} ({1}) started {2}: CPU {3:N0} s = average {4:N0}% of ONE logical CPU over its life' -f $_.Id, $_.Path, $_.StartTime, $_.CPU, (100 * $_.CPU / ((Get-Date) - $_.StartTime).TotalSeconds) }
'sampling 5 minutes (150 samples, 2 s apart); read-only ...'
$n = [Environment]::ProcessorCount
$s = Get-Counter -Counter '\Processor(_Total)\% Processor Time','\Process(terminal64*)\% Processor Time' -SampleInterval 2 -MaxSamples 150
$tot = foreach ($x in $s) { ($x.CounterSamples | Where-Object { $_.Path -like '*processor(_total)*' }).CookedValue }
$mt5 = foreach ($x in $s) { ($x.CounterSamples | Where-Object { $_.Path -like '*process(terminal64*' } | Measure-Object CookedValue -Sum).Sum / $n }
$a = $tot | Measure-Object -Average -Maximum
$b = $mt5 | Measure-Object -Average -Maximum
'whole machine       : average {0:N0}%   peak {1:N0}%   ({2} logical CPUs)' -f $a.Average, $a.Maximum, $n
'MT5, all terminals  : average {0:N0}%   peak {1:N0}%   (share of the whole machine)' -f $b.Average, $b.Maximum
'if B (a second copy of A) were added to ONE terminal: average {0:N0}%   peak {1:N0}%' -f ($a.Average + $b.Average), ($a.Maximum + $b.Maximum)
```

บรรทัดสุดท้าย (ค่าประมาณ) ถ้าเฉลี่ยต่ำกว่า ~70% และพีคต่ำกว่า 90% ถือว่ารับได้ ถ้าเกินให้หยุดแล้วแจ้ง Advisor **ผลวัดบน VPS เครื่องนี้เมื่อ 2026-11-11** (ด้วยบล็อกรุ่น Terminal ตัวเดียว): 2 core / 4 logical CPU, RAM 8 GB ว่าง 4.3 GB; A คือเธรดเดียวที่เต็ม (98% ของ 1 logical CPU ตลอด 10 ชั่วโมง); ทั้งเครื่องเฉลี่ย 29% พีค 53% ส่วน A เดี่ยว ๆ 25% และ 26%; ค่าประมาณเมื่อมี B เพิ่มคือ 54% และ 79% ซึ่งอยู่ในเกณฑ์ แต่นั่นเป็นการบวกเลข ไม่ใช่การรับประกัน: เธรดของ A ไม่มีที่ว่างเหลือ และเมื่อมีเธรดเต็ม 2 ตัวบน 2 physical core งานหนักเป็นช่วง ๆ ของ Collector จะไปใช้ core ร่วมกับตัวใดตัวหนึ่ง จึงต้องสร้างตอนสุดสัปดาห์ ลด Priority ของ B มี Canary และตัดสินใจก่อนตลาดเปิดครั้งแรก (หัวข้อ 9.7) พอ B ขึ้นแล้วให้รันบล็อกนี้ซ้ำ: บรรทัด `MT5, all terminals` คือโหลดรวมจริง (บรรทัดสุดท้ายใช้ไม่ได้แล้ว)

**Baseline ของ A (ตัวนี้คือ Canary ที่จะใช้ซ้ำ):**

```powershell
python C:\Scripts\admin\verify_terminal_exports.py --dir C:\MT5\MQL5\Files
```

ต้องลงท้าย `RESULT: PASS` จดอายุไฟล์ไว้ และจะรัน `python C:\Scripts\check_manifests.py` เพิ่มก็ได้ เพื่อจดว่า Cycle ล่าสุดเป็น READY

**A เก็บข้อมูลไว้ที่ไหน? A ไม่ใช่ Portable Install** ตรวจบน VPS เมื่อ 2026-11-14: `terminal64.exe` รันเป็น `"C:\MT5\terminal64.exe"` **โดยไม่มี** `/portable` โฟลเดอร์ข้อมูลของมันจึงเป็น `%APPDATA%\MetaQuotes\Terminal\<hash>` (ที่นี่คือ `C:\Users\Administrator\AppData\Roaming\MetaQuotes\Terminal\E23367DD11DBEB0EF97D08185EAB7295` ซึ่งไฟล์ `origin.txt` ระบุ `C:\MT5`) และ `C:\MT5` มีแค่ตัวโปรแกรม กราฟ, Indicator, `config` และบัญชีอยู่ในโฟลเดอร์ข้อมูล โปรไฟล์กราฟที่บันทึกไว้อยู่ที่ `<โฟลเดอร์ข้อมูล>\MQL5\Profiles\Charts\<ชื่อโปรไฟล์>\` ส่วน Export ยังไปลงที่ `C:\MT5\MQL5\Files` เพราะพาธนั้นเป็น **Junction** ชี้ไป `<โฟลเดอร์ข้อมูล>\MQL5\Files` (สร้างเมื่อ 2026-09-11) วิธีหาโฟลเดอร์ข้อมูลของ Terminal บน VPS ใดก็ได้:

```powershell
Get-CimInstance Win32_Process -Filter "Name='terminal64.exe'" | ForEach-Object { '{0}  owner={1}  {2}' -f $_.ProcessId, (Invoke-CimMethod -InputObject $_ -MethodName GetOwner).User, $_.CommandLine }
Get-ChildItem "$env:APPDATA\MetaQuotes\Terminal" -Directory | ForEach-Object { '{0}  origin={1}' -f $_.FullName, ((Get-Content (Join-Path $_.FullName 'origin.txt') -ErrorAction SilentlyContinue) -join ' ') }
```

ไม่มี `/portable` ใน Command Line และมีโฟลเดอร์ hash ที่ `origin` คือโฟลเดอร์โปรแกรม แปลว่าเป็น Non-portable (ใน A เมนู File → Open Data Folder เปิดโฟลเดอร์เดียวกัน) **ห้ามโคลน `C:\MT5`:** จะขาดทุกอย่างข้างบน และ `robocopy /E` บน `C:\MT5\MQL5` จะเดินเข้า Junction

**Currency-Index Engine อ่านที่ไหน?** ให้พิมพ์ **เฉพาะตัวแปรนั้นตัวเดียว** เพราะสภาพแวดล้อมของ Service ยังมี API Key และ URL ของ Gateway อยู่ด้วย ห้ามรัน `reg query ... /v AppEnvironmentExtra` เปล่า ๆ และห้าม paste ผลลัพธ์ของมันที่ไหนทั้งสิ้น

```powershell
$k = 'HKLM:\SYSTEM\CurrentControlSet\Services\DavinTradeCurrencyIndexEngine\Parameters'
if (Test-Path $k) { @((Get-ItemProperty $k).AppEnvironmentExtra) | Where-Object { $_ -like 'CGI_EXPORT_DIR=*' } } else { 'service DavinTradeCurrencyIndexEngine not found' }
Get-ChildItem C:\MT5\MQL5\Files -Filter 'OHLCV_*.txt' | Select-Object Name, LastWriteTime
```

จดสิ่งที่พิมพ์ออกมา ถ้าคำสั่งแรกไม่พิมพ์อะไรเลย แปลว่า Engine ใช้ค่าเริ่มต้นของมันคือ `C:/MT5/MQL5/Files` ซึ่งไม่ว่ากรณีไหนก็คือโฟลเดอร์ของ Terminal A คำสั่งที่สองแสดงว่า A เขียนไฟล์ OHLCV ตัวไหนบ้าง: `OHLCV_XAUUSD_M5.txt` และ `OHLCV_XAUUSD_M15.txt` เป็นของ Collector เอง ถ้ามีคู่เงินอื่น (`OHLCV_EURUSD_M5.txt` ฯลฯ) แปลว่า A เป็นที่อยู่ของกราฟ Currency Index ให้ปล่อยไว้บน A (หัวข้อ 7 ปัญหาที่ 2) ส่วนตอนโคลนไป B ให้ดูหัวข้อ 9.3

**ตาข่ายนิรภัย (ไม่บังคับ):** ทำ Snapshot ของ VPS บน Vultr ก่อนเริ่ม (มีค่าใช้จ่าย Davin ตัดสินใจ)

### 9.2 ทำเมื่อไหร่

| ช่วงเวลา                       | กรุงเทพฯ (ICT)                                   | UTC                          | เหมาะกับ                                                                                                                  |
| :----------------------------- | :----------------------------------------------- | :--------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| **ตลาดปิดสุดสัปดาห์** (49 ชม.) | เสาร์ 04:59 ถึงจันทร์ 06:01                      | ศุกร์ 21:59 ถึงอาทิตย์ 23:01 | สร้างทั้งหมด, โหลด Indicator 30 ตัวของ B ครั้งแรก, ซ้อมแบบแห้ง (หัวข้อ 10.4) ไม่มี Tick ไม่มี Cycle: CPU พุ่งก็ไม่เสียหาย |
| พักตลาดรายวัน (62 นาที)        | 04:59 ถึง 06:01 ของเช้าหลังเซสชันจันทร์ถึงพฤหัสฯ | 21:59 ถึง 23:01              | คัดลอกและเปิดครั้งแรก การซิงค์ประวัติอาจต่อเนื่องไปหลังตลาดเปิด                                                           |
| ตลาดเปิด                       | ช่วงอื่น ๆ                                       | ช่วงอื่น ๆ                   | เฉพาะงานที่ต้องใช้ราคาสด: การอุ่น Symbol Specs, การรัน Collector บนฐานข้อมูลชั่วคราว (9.5), การเฝ้า Canary                |

เวลาด้านบนเป็นเวลาหน้าหนาว (Server = UTC+2 จนถึงวันอาทิตย์ที่ 14 มี.ค. 2027 หลังจากนั้นเร็วขึ้น 1 ชั่วโมงทั้งใน UTC และ ICT ตอนที่ US DST ใช้อยู่) คำนวณจาก `is_market_open_xauusd()` ใน Collector **สุดสัปดาห์ถัดไปคือ เสาร์ 14 – อาทิตย์ 15 พฤศจิกายน 2026** ซึ่งอยู่ในช่วง B3 และไม่เป็นไรกับทุกอย่างในหัวข้อนี้ (ไม่มี Cycle รันตอนตลาดปิด)

### 9.3 สร้าง B ที่ C:\MT5-B (Terminal แบบ Portable ประกอบจากตัวโปรแกรมของ A กับโฟลเดอร์ข้อมูลของ A)

**ทำไมต้องทำแบบนี้:** B ต้องเป็น **Portable** เพื่อให้โฟลเดอร์ข้อมูลคือ `C:\MT5-B` และ Export ไปลงที่ `C:\MT5-B\MQL5\Files` (Gateway ตั้งชื่อ Terminal ตามโฟลเดอร์ที่มี `MQL5`: `MT5-B`) A ไม่ใช่ Portable (หัวข้อ 9.1) จึงประกอบ B จากสองที่: **ตัวโปรแกรม** ใน `C:\MT5` และ **โฟลเดอร์ข้อมูลของ A** (`config` กับ `MQL5`: Indicator, ตัว Export ทั้งสอง, โปรไฟล์กราฟที่บันทึกไว้ และค่าตั้งของบัญชี) B จะเปิดมาพร้อมกราฟของ A, Indicator ทุกตัวพร้อม Input และบัญชีเดียวกัน รันบน VPS จริงเมื่อ 2026-11-14 โฟลเดอร์ hash ใน `$d` ข้างล่างเป็นของ A ให้ใช้ของเครื่องคุณ (หัวข้อ 9.1)

1. **ปล่อย A รันต่อไป และสั่งให้ A เซฟกราฟลงดิสก์** ตรวจก่อนว่ากราฟของ A มีตัว Export ปฏิทินข่าวแนบอยู่ (เมื่อ 2026-11-11 ไม่มี ถ้าหายให้แนบกลับตามปัญหาที่ 3 ในหัวข้อ 7) เพื่อให้ B ได้มันไปด้วย จากนั้นใน A: File → Profiles → Save As ใช้ชื่อโปรไฟล์เดิม (หรือชื่อใหม่) แล้วยืนยัน ไม่เปลี่ยนอะไรบนหน้าจอ MetaTrader เขียนไฟล์กราฟเมื่อบันทึกโปรไฟล์หรือปิด Terminal (เท่าที่เรารู้ ไม่ได้เขียนทุกครั้งที่แก้) ถ้าไม่ทำ B อาจได้เลย์เอาต์ที่เก่ากว่าที่เห็นบนจอ หลังบันทึก `<โฟลเดอร์ข้อมูล>\MQL5\Profiles\Charts\<ชื่อโปรไฟล์>\` ต้องมีไฟล์ `.chr` ของวันนี้ (ราว 10 ไฟล์ ไฟล์ละไม่กี่ MB) จากนั้นเปิด PowerShell แบบ Administrator
2. **ตรวจก่อนเริ่ม:**

```powershell
$d = "$env:APPDATA\MetaQuotes\Terminal\E23367DD11DBEB0EF97D08185EAB7295"
Test-Path C:\MT5-B
Get-PSDrive C | Select-Object @{n='FreeGB';e={[math]::Round($_.Free/1GB,1)}}
'A bases GB: ' + [math]::Round(((Get-ChildItem "$d\bases" -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum)/1GB, 2)
```

`Test-Path` ต้องได้ `False` และ FreeGB ต้องมากกว่าขนาด `bases` ของ A มาก (2026-11-14: ว่าง 77.7 GB และ `bases` 0.09 GB)

3. **คัดลอก** อ่านไฟล์ของ A อย่างเดียว ไม่เปลี่ยนอะไรใน A Exit code ของ `robocopy` 0–7 = สำเร็จ (1 = คัดลอกไฟล์แล้ว) และ `/XJ` กันไม่ให้เดินเข้า Junction:

```powershell
$d = "$env:APPDATA\MetaQuotes\Terminal\E23367DD11DBEB0EF97D08185EAB7295"
New-Item -ItemType Directory -Force C:\MT5-B | Out-Null
robocopy C:\MT5 C:\MT5-B terminal64.exe MetaEditor64.exe metatester64.exe Terminal.ico /R:1 /W:1 /NP /NFL /NDL /NJH /NJS
'program files exit code: ' + $LASTEXITCODE
robocopy "$d\config" C:\MT5-B\config /E /XJ /R:1 /W:1 /NP /NFL /NDL /NJH /NJS
'config exit code: ' + $LASTEXITCODE
robocopy "$d\MQL5" C:\MT5-B\MQL5 /E /XJ /R:1 /W:1 /NP /NFL /NDL /NJH /NJS /XD "$d\MQL5\Files" "$d\MQL5\Logs"
'MQL5 exit code: ' + $LASTEXITCODE
New-Item -ItemType Directory -Force C:\MT5-B\MQL5\Files | Out-Null
```

- ที่ไม่คัดลอกโดยตั้งใจ: `bases` (ประวัติราคา: B ดาวน์โหลดเอง และการคัดลอกไฟล์ของ Terminal ที่กำลังรันไม่ปลอดภัย), `MQL5\Files` (B เริ่มด้วยโฟลเดอร์ Export **ว่าง** การตรวจในหัวข้อ 9.5 จึงไม่ถูกไฟล์เก่าของ A หลอก) และ `MQL5\Logs`
- `config` มีค่าตั้งของบัญชีที่ A บันทึกไว้: ห้ามเปิดหรือวางเนื้อไฟล์ที่ไหน

4. **ตรวจผลการคัดลอก:**

```powershell
Test-Path C:\MT5-B\terminal64.exe
(Get-ChildItem C:\MT5-B\MQL5\Indicators -Recurse -Filter *.ex5 | Measure-Object).Count
Get-ChildItem C:\MT5-B\MQL5\Profiles\Charts -Directory | Select-Object -ExpandProperty Name
Select-String -Path C:\MT5-B\config\common.ini -Pattern 'ProfileLast|MaxBars' | ForEach-Object { $_.Line }
```

ควรเห็น `True`, จำนวนไฟล์ `.ex5` (2026-11-14: 288), ชื่อโปรไฟล์ของ A (กับโปรไฟล์ตัวอย่างของ MetaTrader) และ `ProfileLast=` กับ `MaxBars=` (ไม่ต่ำกว่า 3,000)

5. **เปิด B ใน Portable Mode** ใน Session เดียวกับ A และตั้ง Priority ต่ำกว่า เพื่อให้ Export ของ A ยังตรงเวลา:

```powershell
Start-Process -FilePath C:\MT5-B\terminal64.exe -ArgumentList '/portable'
Start-Sleep -Seconds 5
(Get-Process terminal64 | Where-Object { $_.Path -eq 'C:\MT5-B\terminal64.exe' }).PriorityClass = 'BelowNormal'
Get-Process terminal64 | Select-Object Id, PriorityClass, Path
```

ควรเห็น 2 แถว: A (`C:\MT5\...`, Normal) และ B (`C:\MT5-B\...`, BelowNormal) ถ้าไม่ใส่ `/portable` B จะใช้ `%APPDATA%` B ต้องอยู่ใน Windows Session เดียวกับ A: ตัด RDP ได้ไม่เป็นไร แต่ Sign out จะปิดทั้งสองตัว

6. **ดูหน้าต่าง B** (ตัวที่ File → Open Data Folder เปิด `C:\MT5-B`) **บัญชี** เป็นของ A (ชื่อบนหัวหน้าต่างและแท็บ Trade แสดงยอดเงิน) ถ้าโบรกเกอร์ตัดการเชื่อมต่อของตัวหนึ่งเมื่ออีกตัวล็อกอิน (บางโบรกเกอร์จำกัดจำนวน Session พร้อมกัน) ให้หยุดแล้วแจ้ง Advisor: B จะต้องมีล็อกอินของตัวเอง **Profile** เป็นโปรไฟล์ล่าสุดของ A: จำนวนแท็บกราฟเท่ากับ A (2026-11-14: 10 แท็บ คือ M5 4, M15 5, H1 1), ตัว Export ปฏิทินข่าวอยู่บนกราฟ H1, Indicator ทุกตัววาดเส้น ถ้า A เป็นที่อยู่ของกราฟ OHLCV ของ Currency Index (หัวข้อ 9.1) การคัดลอกจะพากราฟเหล่านั้นมาที่ B ด้วย **ให้ปิดกราฟ 7 ตัวนั้นใน B** B มีเฉพาะส่วนที่สลับบทบาท (หัวข้อ 9.4)
7. **ประวัติราคา** รอให้ B ซิงค์ Indicator แต่ละตัวต้องใช้ประมาณ 3,000 แท่งต่อ Timeframe ประวัติ M5 และ M15 ต้องโหลดครบก่อน การคำนวณเต็มรอบแรกจึงจะมีความหมาย ตัวตรวจจะบอกเอง: บรรทัด `ohlcv` เลิก FAIL ด้วยข้อความ "only N of the 3000 bars" ถ้า "Max bars in chart" (Tools → Options → Charts) ใน B ต่ำกว่า 3,000 มันจะไม่มีวันครบ: B รับค่าของ A มาทาง `config` เมื่อ 2026-11-14 ไฟล์ครบ 55 ไฟล์ภายในราว 10 นาทีหลังเปิด (ตลาดปิด)

### 9.4 B ต้องมีอะไรบ้าง

|   # | แหล่งใน Collector | Indicator (`.ex5`)                                        | Prefix ของไฟล์ Export | มีไฟล์ Statistic |
| --: | :---------------- | :-------------------------------------------------------- | :-------------------- | :--------------: |
|   1 | `best_fit_a`      | `2EDTCentroidRegressionBestFitNonMostRecentA_v2_29`       | `Centriod_Best_Fit_A` |        มี        |
|   2 | `best_fit_b`      | `2EDTCentroidRegressionBestFitNonMostRecentB_v2_29`       | `Centriod_Best_Fit_B` |        มี        |
|   3 | `cherry_a`        | `2EDTCentroidRegressionCherryPickA_v2_29`                 | `Cherry-Pick-A`       |        มี        |
|   4 | `cherry_b`        | `2EDTCentroidRegressionCherryPickB_v2_29`                 | `Cherry-Pick-B`       |        มี        |
|   5 | `most_recent`     | `2EDTCentroidRegressionMostRecentLineExtension_v2_29`     | `Most-Recent`         |        มี        |
|   6 | `non_a`           | `2EDTCentroidRegressionNonMostRecentLineExtensionA_v2_29` | `Non-Recent-A`        |        มี        |
|   7 | `non_b`           | `2EDTCentroidRegressionNonMostRecentLineExtensionB_v2_29` | `Non-Recent-B`        |        มี        |
|   8 | `fractal_edt`     | `2EDTFractalBestFitv5_v2_29`                              | `Fractal_EDT`         |        มี        |
|   9 | `ohlcv`           | `ohlcvexportlightweight_v2_29`                            | `OHLCV`               |      ไม่มี       |
|  10 | `resistance`      | `SingleBestResistanceLinev3_v2_29`                        | `Resistance_Line`     |        มี        |
|  11 | `support`         | `SingleBestSupportLinev3_v2_29`                           | `Support_Line`        |        มี        |
|  12 | `sr_levels`       | `SupportAndResistantAutoCalibration_v2_29`                | `SR_Levels`           |        มี        |
|  13 | `sr2_levels`      | `S-R-AutoCalibration_v2_29`                               | `S_R_Levels`          |        มี        |
|  14 | `zscore`          | `zscoreohlccandleexport_v2_29`                            | `ZScore`              |      ไม่มี       |
|  15 | `zigzag`          | `ZigZagExportv43_v2_29`                                   | `ZigZag`              |      ไม่มี       |

แต่ละตัวอยู่บน XAUUSD M5 **และ** M15 ไฟล์ชื่อ `{prefix}_XAUUSD_{M5|M15}.txt` (30 ไฟล์) บวก `{prefix}_XAUUSD_{TF}_Statistic.txt` ของ 12 ตัวที่ระบุ "มี" (24 ไฟล์) บวก `EconomicCalendar.txt` และ `SymbolSpecs_XAUUSD.txt` รวม **56 ไฟล์** `TrendlineDrawing_v2_29` ก็ Export เช่นกัน (`Trendline_Drawing_*`) แต่ Collector ไม่มีแหล่งรองรับ ถ้ามีบน A มันจะมาพร้อมการโคลน และจะถูกแสดงเป็น "other files" เฉย ๆ

### 9.5 ตรวจ B (อ่านอย่างเดียวทุกขั้น)

1. **ทุกไฟล์ สด และครบ:**

```powershell
python C:\Scripts\admin\verify_terminal_exports.py --dir C:\MT5-B\MQL5\Files
```

ผลที่คาดหวัง `RESULT: PASS` 56 บรรทัด มี 2 บรรทัดที่ FAIL ได้เป็นปกติช่วงแรก: `calendar` จนกว่าตัว Export ปฏิทินจะเขียนครั้งแรก (ทุก 15 นาที) และ `symbol specs` จนกว่าจะมีตัวอย่าง Spread 30 ตัวที่เก็บ **ขณะราคายังวิ่ง** (ประมาณ 30 นาทีหลังตลาดเปิด) ตอนตลาดปิดการตรวจแท่งล่าสุดจะถูกข้าม (บรรทัดนั้นจะบอก) และตรวจเฉพาะอายุไฟล์ เติม `--ignore-market-hours` เพื่อบังคับตรวจ

2. **B สลับกับ A ได้จริงไหม?**

```powershell
python C:\Scripts\admin\verify_terminal_exports.py --dir C:\MT5-B\MQL5\Files --compare-dir C:\MT5\MQL5\Files
```

เพิ่มการตรวจ 2 อย่าง _OHLC parity_: แท่งที่ปิดแล้วล่าสุด M5 288 แท่งและ M15 96 แท่งต้องตรงกับของ A เป๊ะ (สอง Terminal บนโบรกเกอร์เดียวกันเห็นแท่งที่ปิดแล้วเหมือนกัน ไม่เทียบ Tick Volume) _Config parity_: ไฟล์ Statistic ทั้ง 24 ไฟล์ต้องมีค่าคอนฟิกเหมือนกันตามนิยามของ Collector เอง (`STAT_CONFIG_LABELS` ที่ถูก Hash เป็น `config_hash`) เมื่อผ่านทั้งคู่ การ Promote จะเปลี่ยน "Terminal" และไม่เปลี่ยนอย่างอื่น ถ้าบรรทัด config FAIL มันจะบอกชื่อ Input ที่ต่าง (`'Time-Decay Lambda': this=0.5 other=0.0`) ให้แก้ **B** ห้ามแก้ A

3. **รัน Collector ตัวจริงบนฐานข้อมูลชั่วคราว** (เป็นการตรวจที่แรงที่สุดที่ทำได้ก่อน Promote จริง: ใช้ Parser และ Cross-source Validation ของ Collector เองกับไฟล์ของ B) ตอน XAUUSD เปิดอยู่:

```powershell
C:\Python311\python.exe C:\Scripts\collector\export_collector_validator_v2.py --export-dir C:\MT5-B\MQL5\Files --db C:\Scripts\database\scratch_b_check.db --timeframes M5,M15 --once
echo $LASTEXITCODE
Remove-Item C:\Scripts\database\scratch_b_check.db*
```

ผลที่คาดหวัง บรรทัด `✅ Cycle N validated` หนึ่งบรรทัดสำหรับ M5 และอีกหนึ่งบรรทัดสำหรับ M15 (เป็น Cycle 1 และ 2 ในฐานข้อมูลชั่วคราวใหม่) และ Exit code 0 ตอนตลาดปิดให้เพิ่ม `--no-market-hours --no-completeness` (ถ้าไม่ใส่ Cycle จะถูกข้าม หรือถูกปฏิเสธว่า Stale) มันเขียนเฉพาะไฟล์ชั่วคราว **ห้ามส่ง `xauusd.db` เป็นอาร์กิวเมนต์เด็ดขาด** ถ้าลองไม่ผ่านมันจะ Retry อีก 2 ครั้งห่างกัน 65 วินาที จึงควรเผื่อเวลาถึง 3 นาที Collector ตัวจริงอยู่ที่ `C:\Scripts\collector\export_collector_validator_v2.py` ส่วน `C:\Scripts\export_collector_validator_v2.py` ที่เอกสารรุ่นก่อนใช้ **ไม่มีอยู่จริง** (การลองเมื่อ 2026-11-14 ด้วยพาธนั้นขึ้น "No such file" และไม่ได้สร้างอะไร)

4. **หลัง Rebuild Indicator ใด ๆ** ต้องเช็กว่าไฟล์ Statistic ใหม่มี Section ใหม่จริง ตัวตรวจทำให้เอง (`[EDT CHANNEL]`, `[CENTROIDS_DETAIL]`, `[FROZEN_SNAPSHOT]` สำหรับไฟล์ Centroid 7 ไฟล์ และ `[SUPPORT-RESISTANCE ...]` สำหรับไฟล์ S/R 2 ไฟล์)

### 9.6 ติดตั้ง Centroid Watchdog (อ่านอย่างเดียว ปลอดภัยระหว่าง B3)

มันอ่านไฟล์ `.txt` และส่ง Webhook ไม่เปิดฐานข้อมูล ใน `install_centroid_watchdog_service.bat` โฟลเดอร์ที่เฝ้าคือ B และโฟลเดอร์ "active" คือ A ซึ่งตั้งแต่ 2026-11-10 ค่าเริ่มต้นเป็น `C:\MT5\MQL5\Files` (เดิมเป็น `C:\MT5-A`) สคริปต์ยังปฏิเสธการติดตั้งเมื่อไม่พบไฟล์ Watchdog ในตำแหน่งที่คาดไว้ **ให้ติดตั้งตอนที่ B กำลังรันอยู่ ไม่ใช่ตอนที่ B ปิด:** Watchdog จะตรวจก่อนว่าไฟล์ centroid statistic ของ B ถูกเขียนภายใน 15 นาทีล่าสุดหรือไม่ (`WATCHDOG_STALE_FILE_MINUTES`) ถ้าไม่ จะบันทึก error `STANDBY EXPORTS ARE STALE ... Centroid detection is BLIND` หนึ่งครั้ง (และส่ง Webhook ถ้าตั้งไว้) ไม่เฝ้าดูอะไร และกลับมาทำงานเองเมื่อ B export อีกครั้ง ระหว่าง B3 เราปิด B ไว้ (9.7) การติดตั้งตอนนั้นจึงปลอดภัยแต่จะได้แค่บรรทัด error นั้น ให้ทำการตรวจแบบ log-only หนึ่งวันด้านล่างหลังจากเปิด B ใหม่แล้ว

- **ปล่อยช่อง Webhook URL ให้ว่าง** ในไฟล์ รันแบบ Log-only 1 วัน (การแจ้งเตือนยังถูกเขียนเต็มใน `centroid_watchdog.log`) เช็กว่ามีบรรทัด "seeded" 14 บรรทัดและไม่มีการแจ้งเตือน แล้วจึงตั้ง URL **บน Service บน VPS เท่านั้น** ด้วย `nssm set DavinTradeCentroidWatchdog AppEnvironmentExtra ...` (ต้องพิมพ์ตัวแปรซ้ำครบทุกตัว หัวข้อ 8.3) Webhook URL คือ Credential: ห้ามเขียนลงไฟล์ที่ Git ติดตามเด็ดขาด
- มันต้องการให้ไฟล์ Statistic ของ Centroid 7 ไฟล์บน B มี `[CENTROIDS_DETAIL]` (ขั้น 9.5 ตรวจให้แล้ว)

### 9.7 ระหว่างที่ B อุ่นเครื่อง: Canary และกฎยกเลิก

**ตกลงกับ Davin เมื่อ 2026-11-11: ปิด B ก่อนตลาดเปิดครั้งแรกหลังสร้าง B (File → Exit) แล้วเปิดใหม่หลัง Stage B3 จบ** ผลวัดวันที่ 2026-11-11 แสดงว่าเธรดคำนวณ Indicator ของ A ไม่มีที่ว่างเหลือ (98% ของ 1 logical CPU) บน VPS ที่มี 2 physical core ผลที่ตามมา: บรรทัด `symbol specs` ของ B และการเช็กแท่งล่าสุด ซึ่งต้องใช้ราคาสด จะผ่านได้หลัง B3 เท่านั้น ตอนที่ B กลับมารันผ่านตลาดเปิดอีกรอบ ถ้าวันหน้าเปลี่ยนใจ ให้ปล่อย B รันผ่านช่วงตลาดเปิดเฉพาะเมื่อ Canary ของ A นิ่งตลอด 1 ชั่วโมงแรก ถ้าอายุไฟล์ของ A พุ่ง หรือ Gateway ขึ้น `NO_STATS_AT_SLOT` หรือ slot ช้าลง ให้ปิด B แล้วเปิดใหม่หลัง B3 จบ (การซ้อมจริงอยู่หลัง B3 อยู่แล้ว)

A คือ Canary ในชั่วโมงแรกหลัง B เริ่มทำงาน และทุกครั้งที่ B โหลดใหม่ ให้รันทุก ๆ 2–3 นาที:

```powershell
python C:\Scripts\admin\verify_terminal_exports.py --dir C:\MT5\MQL5\Files --quiet
```

และดู `C:\Scripts\logs\collector.err.log` หาบรรทัด `❌ Cycle ... rejected` หรือ `gave up after 3 attempts` และดู `check_manifests.py` หา Cycle ที่ไม่ใช่ READY

**ยกเลิกทันที** (ปิด B; A ไม่ได้รับผลกระทบ) ถ้า: การตรวจ A FAIL ติดกัน 2 ครั้ง หรือมี Cycle ถูกปฏิเสธ หรือ CPU อยู่เกิน ~90% นาน 5 นาที ปิด B จากหน้าต่างของมันเอง (File → Exit) หรือจาก PowerShell โดยกรองด้วยพาธเพื่อไม่ให้พลาดไปโดน A:

```powershell
Get-Process terminal64 | Where-Object { $_.Path -eq 'C:\MT5-B\terminal64.exe' } | Stop-Process
```

ค่อยลองใหม่ตอนเงียบกว่านี้ หรือโหลดแท็บกราฟทีละน้อยลง เมื่อ B โหลดประวัติครบและคำนวณเต็มรอบแรกเสร็จ ภาระจะนิ่งลง ให้เฝ้า A ต่ออีกชั่วโมง

### 9.8 หลัง B ขึ้นแล้ว

- **การเริ่มเองหลัง VPS Reboot** ดูว่า A ถูกเริ่มด้วยวิธีใด (โฟลเดอร์ Startup หรือ Task Scheduler) แล้วทำแบบเดียวกันให้ B พร้อม `/portable` และใน Session เดียวกัน ถ้า Reboot แล้ว B ไม่ขึ้น B จะเป็น "Cold Standby" ซึ่งคือความล้มเหลวเดียวที่ดีไซน์ทั้งหมดนี้มีไว้ป้องกัน **พบเมื่อ 2026-11-18:** A ไม่มีการเริ่มเอง หลัง VPS Reboot ระหว่างวันที่ 14 ถึง 18 พ.ย. Davin ต้องเปิด A ด้วยมือ จึงไม่มีอะไรให้ทำตามสำหรับ B: หลัง Reboot ทุกครั้ง Terminal ทั้งสองจะปิดอยู่จนกว่าจะมีคนเปิด (เปิด A ก่อน แล้วเปิด B ด้วยคำสั่งใน 9.3 ขั้นที่ 5) และ Collector จะปฏิเสธทุก Cycle จนกว่า A จะ Export อีกครั้ง การเพิ่มการเริ่มเองให้ทั้งสอง (การเริ่มตอน Logon ต้องให้ VPS Sign in เองได้ ซึ่งหมายถึงเก็บรหัสผ่านไว้บน VPS) เป็นการตัดสินใจของ Davin ระหว่างนี้ให้ใช้ลำดับเปิดด้วยมือข้างต้น
- **ซ้อม Frozen Baseline บน B** (หัวข้อ 8.6; ไม่กระทบ Production): เมนู [4] เลือก B เป็นต้นทาง โหลด Preset ที่สร้างเข้า Indicator Centroid 14 ตัวของ B ด้วยมือ เมนู [5] ต้องขึ้น `ALL FROZEN` แล้วโหลด `DAVINTRADE_DYNAMIC.set` กลับเข้า 14 ตัวเดิม **ยังไม่เคยทำกับ MT5 จริง** Preset ถูกเขียนเป็นข้อความ UTF-8 ส่วน MetaTrader ปกติบันทึก `.set` เป็น UTF-16 เชื่อว่าอ่านได้ทั้งสองแบบ ให้โหลด **ตัวเดียว** ก่อนแล้วดูแท็บ Inputs ก่อนทำอีก 13 ตัว ถ้า MetaTrader ฟ้องหรือค่าไม่ถูกโหลด ให้หยุดแล้วรายงาน อย่าหาทางเลี่ยงเอง
- **B ปรับจูนได้อิสระ** (ไม่มีอะไรอ่านมัน) แต่หลังจากนั้นมันจะไม่เท่ากับ A และการตรวจ Parity จะบอกเอง ก่อนซ้อมทุกครั้ง ให้คืน B กลับเป็นค่าเดียวกับ A
- **ทำให้ Build ของ Indicator ใน B เท่ากับ A เสมอ** B มีสำเนาไฟล์ที่คอมไพล์แล้วของตัวเอง หลังคอมไพล์ใหม่บน A ทุกครั้ง (ได้ `.ex5` ใหม่จาก `.mq5` ที่แก้) ให้คัดลอก `.ex5` ที่เปลี่ยนของ A ไปใส่ใน B, รีสตาร์ท B (9.3 ขั้นที่ 5) แล้วเทียบ SHA-256 ของแต่ละคู่ เพราะเดือน พ.ย. 2026 B เก็บ Build ก่อนการหน่วง SSA ไว้ กิน CPU ตรรกะเต็มหนึ่งตัวนานหลายวัน และ Export แท่งช้าถึง 1 ชม. 45 นาที (Finding 18 ในเอกสารส่งต่อ) การรีสตาร์ท B ทำให้บรรทัด `symbol specs` ต้องรอราคาสดราว 30 นาที (ดู 10.4 ข้อ 1) บล็อกตรวจก่อนซ้อมของการซ้อมแบบแห้งจะพิมพ์ `10 of 10 same` เมื่อไฟล์ทั้ง 10 ตัว (Indicator Centroid 7 ตัว, Fractal 1 ตัว, Single Best Support/Resistance 2 ตัว) เหมือนกัน

---

## 10. ซ้อมการ Promote: จะเกิดอะไรขึ้น และทำเมื่อไหร่

### 10.1 การ Promote ทำอะไรบ้าง (ตรวจเทียบกับโค้ดจริง 2026-11-10)

| ขั้น | ที่ไหน                               | เกิดอะไรขึ้น                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :--- | :----------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `switch_collector_terminal.py apply` | เพิ่ม (ไป B) หรือลบ (กลับ A) อาร์กิวเมนต์ `--export-dir` หรือแทนค่าถ้า Service มีอยู่แล้ว และไม่เปลี่ยนอย่างอื่น: สำรองค่า, `nssm set`, อ่านค่ากลับ, `nssm restart` Collector หยุดไม่กี่วินาที Push Worker ไม่ถูกแตะ                                                                                                                                                                                                                                                         |
| 2    | Collector                            | Cycle ถัดไปอ่านจาก B ทุก Cycle เก็บโฟลเดอร์ต้นทางไว้ และ Push Worker ตั้งชื่อ Terminal ตามโฟลเดอร์ที่มี `MQL5`: `MT5` กลายเป็น `MT5-B` ใน Cycle Manifest                                                                                                                                                                                                                                                                                                                     |
| 3    | `promote_cycle`                      | เขียนทับทั้งหน้าต่างด้วย `INSERT OR REPLACE` และล้าง `synced_at` Worker ส่งใหม่: M5 ล่าสุด 288 แท่งและ M15 ล่าสุด 96 แท่งก่อน แล้ว Manifest แล้วที่เหลือเรียงจากเก่า                                                                                                                                                                                                                                                                                                         |
| 4    | Gateway `detectPromote`              | เทียบกับ **Cycle ก่อนหน้า** อย่างใดอย่างหนึ่ง: ชื่อ Terminal, **`config_hash` ของแหล่งใดก็ได้**, **โหมด Projection ของแหล่งใดก็ได้** แล้วเขียนแถว `PROMOTE` ใน `cycle_events` (พร้อมค่าก่อนหน้า) และทำเครื่องหมาย Cycle เป็น RETUNING                                                                                                                                                                                                                                        |
| 5    | Sensor                               | RETUNING ถูก **อ่านและบันทึก** ในทุกแถวของ `mcd_outputs` (`retuning_observed`) แต่ **ถูกบังคับใช้** (ทุก Sensor เป็น CAUTIONARY, `retuning_applied`) เฉพาะเมื่อ `SENSOR_RETUNING_ENFORCED=true` บน Gateway ซึ่งยังไม่ตั้งจนถึง B5                                                                                                                                                                                                                                            |
| 6    | Gateway                              | RETUNING จบที่ Manifest แรกที่ **ผ่านการยืนยัน** (READY) และนับแถวในหน้าต่างที่ `cycle_id` เก่ากว่า Cycle ที่ Promote ได้ **0** แล้วเขียน `RETUNE_COMPLETE`                                                                                                                                                                                                                                                                                                                  |
| 7    | ใช้เวลานานแค่ไหน                     | **ไม่ทราบ** การจำลองของ session B (2026-10-02): Worker ส่งได้ 100–200 แถว/นาที ต้องใช้ ~10 วันทำการ, 300 ~6 วัน, 400 ~4 วัน, 600 ~ครึ่งวัน, 800 = 1 slot อัตราจริงยังไม่เคยวัด (เอกสารปัญหาที่ค้างอยู่ประมาณ 375–600) Stage B2 วันที่ 2026-11-10 วัดได้มัธยฐาน 273 วินาทีจาก slot ถึง READY เพราะ Worker ส่งทีละแถว **Decision 1 (RETUNING จบอย่างไร) ยังถูกระบุว่าเปิดอยู่** ใน `waiting-on.md` และในแถว B5 ของ `deploy-stack-d-step3.md` ไม่พบบันทึกว่า Davin ตัดสินใจแล้ว |
| 8    | Rollback                             | คือ **Promote ครั้งที่สอง**: ชื่อ Terminal เปลี่ยนอีก และ "Promote ชนะทุกอย่าง รวมถึง RETUNING ที่กำลังจะจบ" (`retuning.ts`)                                                                                                                                                                                                                                                                                                                                                 |

เพิ่มเติมจาก `retuning.ts`: แหล่งที่มี Hash ในแค่ 1 จาก 2 Cycle ไม่นับเป็น Promote และการปรับ Indicator M15 อย่างเดียวจะไม่ถูกตรวจพบ ส่วนชื่อ Terminal, ค่าจูน หรือโหมดที่เปลี่ยนบน M5 ถูกตรวจพบเสมอ

**อัปเดต 2026-11-23 เรื่องแถวที่ 7 (RETUNING นานแค่ไหน)** ตัวเลขในแถวนั้นเป็นการประมาณก่อนมีเหตุการณ์จริง เมื่อ 17–18 พ.ย. 2026 RETUNING ซึ่งเปิดค้างมาตั้งแต่ 10 พ.ย. จาก Promote ปลอม 223 ครั้ง (config_hash ไม่นิ่ง) ค้างต่ออีก 14 ชม. 10 นาทีหลัง Promote ครั้งสุดท้าย แต่สาเหตุไม่ใช่อัตราการส่งข้อมูล: Gateway ปฏิเสธแท่ง M5 ที่เก่ากว่า 7 วัน ส่วนที่เก่าที่สุดของหน้าต่าง 3,000 แท่งจึงส่งซ้ำไม่ได้เลย เมื่อใช้การส่งแบบ Batch (`/api/v1/market-data/batch`) และเพิ่มเพดานอายุเป็น 18 วัน (`MARKET_DATA_MAX_AGE_DAYS`, commit `157b841d`) `RETUNE_COMPLETE` เกิดขึ้น 6.3 นาทีหลัง Gateway ตัวที่แก้เริ่มทำงาน เมื่อมีทั้งสองอย่างให้คาดว่าเป็นหลักนาที ไม่ใช่หลักวัน แต่ยังไม่เคยวัดบนการสลับ Terminal จริง และ **Decision 1 ยังเปิดอยู่** (เอกสารส่งต่อ finding 21)

### 10.2 มีผลอย่างไรกับ Stage B3

การ Promote จริงระหว่าง B3 จะทำให้ทุก Cycle เป็น RETUNING จนถึง `RETUNE_COMPLETE` ซึ่งอาจนานเป็นวัน ข้อมูลไม่ได้หายไป: แถวเหล่านั้นมี `retuning_observed = true` และ `certify-state-statistics.js --exclude-retuning` ตัดทิ้งได้ แต่ Cycle ที่สะอาดซึ่งนับไปสู่เกณฑ์ n >= 30 และสัดส่วนสถานะที่ B3 ต้องการแสดง จะเสียไปตลอดช่วงนั้น **สรุป: ห้าม Promote จริงระหว่าง B3 และด้วยกฎเดียวกัน ห้ามแตะสิ่งที่เปลี่ยนคอนฟิกหรือโหมดของ A** ทุกอย่างในหัวข้อ 9 อยู่นอกกฎนี้

### 10.3 การซ้อมมี 2 แบบ

|                  | **ซ้อมแบบแห้ง** (กลไก)                                                         | **ซ้อมจริง** (Stage B5)                                                                                          |
| :--------------- | :----------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| เมื่อไหร่        | สุดสัปดาห์หรือพักตลาดรายวัน ขณะ XAUUSD **ปิด** ปลอดภัยระหว่าง B3               | หลัง B3 และ B4 เมื่อตัดสินใจ Decision 1 แล้ว                                                                     |
| พิสูจน์อะไร      | เครื่องมือ, การสลับ NSSM และ Restart, บรรทัด Log, การ Rollback, ระยะเวลาที่ใช้ | แถว `PROMOTE`, RETUNING, CAUTIONARY (เมื่อเปิด Enforcement), `RETUNE_COMPLETE` และ RETUNING ใช้เวลานานแค่ไหนจริง |
| ไม่แสดงให้เห็น   | ปฏิกิริยาของ Gateway: **ไม่มี Cycle รันขณะตลาดปิด**                            |                                                                                                                  |
| Gateway เห็นอะไร | ไม่เห็นอะไรเลย ถ้า A กลับมาเป็นตัวหลัก **ก่อนตลาดเปิด**                        | เห็นทั้งหมดข้างบน                                                                                                |
| ความเสี่ยงต่อ B3 | ไม่มี ถ้า A กลับมาก่อนตลาดเปิด                                                 | ห้ามซ้อนทับ B3                                                                                                   |

### 10.4 ซ้อมแบบแห้ง ทีละขั้น

ทำเช้า ๆ วันเสาร์ (เวลากรุงเทพฯ) ให้จบในรอบเดียว และกลับมาที่ A ให้เรียบร้อยก่อนอาทิตย์ 22:00 UTC (จันทร์ 05:00 ICT) โดยเผื่อเวลาไว้เยอะ ๆ **ถ้า Collector ยังชี้ที่ B ตอนตลาดเปิด Cycle แรกของวันจันทร์จะมาจาก B: นั่นคือ PROMOTE จริงกลางช่วง B3** VPS Reboot ขณะชี้ที่ B ก็ให้ผลเหมือนกัน ดังนั้นอย่าทำค้างครึ่งทาง ซ้อมครั้งแรกทำเมื่อเสาร์ 21 พ.ย. 2026 (Davin บน VPS, 02:33Z ถึง 03:05Z ประมาณครึ่งชั่วโมง ไม่ใช้ `FORCE` Collector อยู่ที่ B 14 นาที) บันทึกพร้อมหน้าจอทุกขั้นอยู่ใน `docs/handoffs/2026-11-21-dry-rehearsal-collector-switch-pack.md` ซึ่งมีบล็อกตรวจแบบอ่านอย่างเดียวสองบล็อก (ก่อนซ้อมคือบล็อก P และหลังซ้อมคือบล็อก V) ให้ใช้ซ้ำ

1. **เงื่อนไขก่อนเริ่ม:** สร้าง B แล้ว (หัวข้อ 9) และรันผ่านตลาดเปิดมาแล้ว โดยมีไฟล์ `.ex5` ของ Indicator 10 ตัวเหมือน A ทุกไบต์ (**หลังคอมไพล์ใหม่บน A ทุกครั้ง ให้คัดลอก `.ex5` ทั้ง 10 ตัวของ A ไปใส่ใน B แล้วตรวจ Hash**: เดือน พ.ย. 2026 B เก็บ Build ก่อนการหน่วง SSA ไว้ จึงกิน CPU ตรรกะเต็มหนึ่งตัวนานหลายวันและ Export แท่งช้าถึง 1 ชม. 45 นาที ดู Finding 18 ในเอกสารส่งต่อ); `verify_terminal_exports.py --dir B --compare-dir A` ขึ้น PASS (59 ข้อ บรรทัดแท่งล่าสุดถูกข้ามตอนตลาดปิด); เคยรัน Collector บนฐานข้อมูลชั่วคราวตาม 9.5 ไว้แล้วตอนตลาดเปิด **ในสุดสัปดาห์ที่สร้าง B เอง B ยังทำสองข้อหลังไม่ได้:** บรรทัด `symbol specs` จะ FAIL จนกว่า B จะได้ราคาสดราว 30 นาทีหลังตลาดเปิด (ตัว Export เก็บตัวอย่าง Spread เฉพาะตอนที่ราคาล่าสุดเก่าไม่เกิน 120 วินาที ตลาดปิดจึงไม่ได้ตัวอย่างเลย) และการรัน Collector บนฐานข้อมูลชั่วคราวทำได้เฉพาะแบบตลาดปิดด้วย Flag สองตัว เมนูแบตช์จะขึ้น `Export check: FAILED` และให้พิมพ์คำว่า `FORCE` แทน `Y` มีสองทาง: ซ้อมในช่วงตลาดปิดรอบถัดไปหลังจาก B ผ่านตลาดเปิดมาแล้วหนึ่งรอบ (สะอาดกว่า ไม่ต้องใช้ `FORCE`) หรือยอมใช้ `FORCE` สำหรับการซ้อมครั้งนี้ครั้งเดียว ซึ่งย้อนกลับก่อนตลาดเปิด (เมื่อ 2026-11-21 B รันมาตั้งแต่ 19 พ.ย. ผลตรวจผ่านและไม่ต้องใช้ `FORCE`) **อย่ารีสตาร์ท B ก่อนซ้อม** ด้วยเหตุผลเดียวกัน ก่อนเริ่มให้รันบล็อกตรวจก่อนซ้อมแบบอ่านอย่างเดียว (บล็อก P ในเอกสารชุดซ้อม): Hash SHA-256 ของเครื่องมือสามตัว, `nssm` อยู่ใน PATH, `status`, Verifier กับ A และกับ B เทียบ A, Hash ของ `.ex5` ทั้ง 10 ตัว, เวลาเริ่มของ `terminal64` ทั้งสองตัว, Service ต่าง ๆ, ที่ว่างในดิสก์ และบรรทัดท้ายของ Log
2. **จดสถานะ:** เปิดเมนูจาก PowerShell แบบ Administrator ด้วย `& 'C:\Scripts\admin\promote_terminal.bat'` (เหมือนคลิกขวา Run as administrator แต่คัดลอกหน้าจอจากหน้าต่างเดียวกันได้) หน้าแรกต้องขึ้น `Reads exports   : C:\MT5\MQL5\Files` พร้อมบรรทัด `[the script's built-in default: the service has no --export-dir]`, `Active terminal : A    gateway terminal_id: MT5` และ `* Terminal A is active. To promote the standby, choose [2].` เมนูล้างหน้าจอทุกหน้า จึงต้องคัดลอกหน้าจอก่อนกดปุ่มต่อ หน้าจอตอนสลับยาวประมาณ 80 บรรทัด (ขยายหน้าต่างให้ใหญ่) รันเมนู [6] กับ A: PASS
3. **สลับ:** เมนู [2] อ่านแผน: `AppParameters after` คือพาธสคริปต์เดิมบวก ` --export-dir C:\MT5-B\MQL5\Files` ต่อท้าย ข้อความต้องบอกว่า `Only one thing changes: --export-dir C:\MT5-B\MQL5\Files is ADDED at the end` และมีหมายเหตุว่า XAUUSD CLOSED; `[1/2]` ต้องจบด้วย `RESULT: PASS` และหน้าจอต้องมี `Export check: PASSED.`; หมายเหตุ Frozen (จะขึ้น "NOT frozen" ถ้าไม่ได้ซ้อมหัวข้อ 8.6: ไม่เป็นไร) พิมพ์ `Y` หน้าจอตอนสลับพิมพ์แผนซ้ำอีกครั้ง แล้วตามด้วย `Saved the current AppParameters to C:\Scripts\logs\promote_backups\MT5Collector_AppParameters_<เวลา>.json`, `AppParameters set and read back: OK`, `Service restarted: RUNNING`, `DONE. MT5Collector now reads C:\MT5-B\MQL5\Files.`, คำสั่งย้อนกลับด้วยมือ และบรรทัดท้ายของ Log สองอย่างในหน้านั้นเป็นเรื่องปกติ: Log มี `Traceback ... KeyboardInterrupt` ที่ `time.sleep` คือ NSSM สั่งหยุดโปรเซสเก่าด้วย Ctrl+C ไม่ใช่ข้อผิดพลาด แล้วบรรทัดเริ่มต้นตามมา และบรรทัดปิดท้ายที่บอกว่า `Within 5 minutes a "Cycle ... validated" line must follow` ใช้ได้เฉพาะตอนตลาดเปิด (ตลาดปิด: ดูข้อ 4) ที่เห็นเมื่อ 2026-11-21: จากเวลาในชื่อไฟล์สำรอง (02:45:55) ถึงบรรทัดเริ่มต้น (02:45:56) ใช้เวลา 1 ถึง 2 วินาที
4. **ตรวจ:** Log stderr (เมนู [3] แสดงให้) ขึ้นบรรทัดเริ่มต้น `exports=C:\MT5-B\MQL5\Files` และใน slot ถัดไป (ภายใน 5 นาที) ขึ้น `💤 Market closed — skipping M5 slot ...` (ในไฟล์ Log อีโมจิจะแสดงเป็น `\U0001f4a4`) นี่คือสิ่งที่คาดไว้ และเป็นเหตุผลที่ Gateway ไม่เห็นอะไร เมนูหลักตอนนี้ต้องขึ้น `Reads exports   : C:\MT5-B\MQL5\Files`, `Active terminal : B    gateway terminal_id: MT5-B` และ `* Terminal B is active. To roll back to Terminal A, choose [1].` อย่าอยู่ที่ B นานเกินจำเป็น (เมื่อ 2026-11-21 อยู่ 14 นาที)
5. **Rollback:** เมนู [1] แผนต้องลบอาร์กิวเมนต์ออก (REMOVE): `AppParameters after` คือพาธสคริปต์เดิมล้วน ๆ และข้อความต้องบอกว่า `the --export-dir argument is REMOVED again` `Export check: PASSED` แล้วพิมพ์ `Y` บรรทัดเริ่มต้นต้องแสดง `exports=C:\MT5\MQL5\Files` และใน slot ถัดไปขึ้น `Market closed — skipping` อีกครั้ง ออกจากเมนูด้วย [0] แล้วรันบล็อกตรวจหลังซ้อม (บล็อก V ในเอกสารชุดซ้อม แบบอ่านอย่างเดียว): `status` ต้องบอก Terminal A และไม่มี `--export-dir`; `AppParameters` ในรีจิสทรีต้อง `IDENTICAL` กับสตริงเดิม; ไฟล์สำรองสองไฟล์ล่าสุดใน `C:\Scripts\logs\promote_backups` ต้องเก็บสตริงที่ถูกต้อง (ไฟล์ที่เขียนตอนสลับไป B เก็บพาธสคริปต์ล้วน ๆ และ `change=add` ไฟล์ที่เขียนตอน Rollback เก็บสตริงที่มี `--export-dir` ของ B และ `change=remove`); A ผ่าน Verifier (56 ข้อ); `terminal64` ทั้งสองตัวยังมีเวลาเริ่มเดิม; Service ทั้งหมด Running (เมนู [6] กับ A ใช้ดูตารางเต็มได้)
6. **พิสูจน์ว่าไม่มีอะไรเกิดขึ้น:** หลัง Cycle แรก ๆ ของวันจันทร์ (หลัง 06:10 เวลากรุงเทพฯ) รันบล็อก V ซ้ำ: Log ต้องมีบรรทัด `✅ Cycle N validated` และ A ผ่าน Verifier พร้อมกฎแท่งล่าสุด จากนั้น `SELECT event_type, effective_slot, terminal_id FROM cycle_events ORDER BY effective_slot DESC LIMIT 5;` ต้องไม่มีแถว `PROMOTE` ใหม่ (Query อยู่ใน `docs/runbooks/mt5-terminal-promote.md` หัวข้อ 4)

สิ่งที่ซ้อมแบบนี้ **ไม่พิสูจน์**: Cycle จริงที่อ่านจาก B, การส่งหน้าต่างที่ re-queue, Stale-export guard กับข้อมูลสดของ B, RETUNING การรัน Scratch ใน 9.5 ครอบคลุม Parser และ Validation ล่วงหน้าแล้ว ส่วนที่เหลือต้องรอซ้อมจริง

### 10.5 ซ้อมจริง (B5) หลัง B3 และ B4

เงื่อนไข: หลักฐาน B3 ครบและเขียน B4 แล้ว; **ตัดสินใจ Decision 1 แล้ว หรือยอมรับต้นทุนของมัน** (RETUNING หลายชั่วโมงถึงหลายวันถ้าใช้ Option A); `verify_terminal_exports.py --dir B --compare-dir A` ผ่าน เพื่อให้เปลี่ยนแค่ Terminal; Davin ตัดสินใจเรื่อง `SENSOR_RETUNING_ENFORCED=true` ตลอดช่วงนั้น (เป็นตัวแปรบน Railway และต้อง Redeploy; B5 ต้องการเห็นค่า CAUTIONARY จริง)

**อัปเดต 2026-11-23:** "หลายชั่วโมงถึงหลายวัน" ข้างบนเป็นการประมาณก่อนเหตุการณ์ที่อธิบายใน 10.1 (อัปเดตใต้ตาราง) เมื่อมี Batch และเพดานอายุ 18 วัน RETUNING จริงจบใน 6.3 นาทีหลัง Gateway ถูกแก้ ให้ถือเป็นขอบเขตบน ไม่ใช่ค่าที่สังเกตได้ จนกว่าการซ้อมจริงจะวัด

**จังหวะที่แนะนำ ซึ่งเป็นสมมติฐานที่ยังไม่เคยทดสอบ:** Promote ประมาณ 1 ชั่วโมงก่อนตลาดปิดวันศุกร์ (ประมาณ 20:55 UTC = เสาร์ 03:55 ICT ในเวลาหน้าหนาว) หลังตลาดปิดไม่มี Cycle ใดมา re-queue หน้าต่าง Push Worker จึงมีโอกาสระบายคิวค้างตลอดสุดสัปดาห์ และ Manifest แรกที่ผ่านการยืนยันหลังตลาดเปิดคืนวันอาทิตย์อาจนับได้ 0 แล้วเขียน `RETUNE_COMPLETE`: ได้เรื่องราว PROMOTE → RETUNING → RETUNE_COMPLETE ครบ โดยกระทบเฉพาะ Cycle สดชั่วโมงสุดท้าย ถ้า Worker ระบาย ~6,000 แถวไม่หมดในหนึ่งสุดสัปดาห์ นั่นคือคำตอบของคำถามเรื่อง Throughput วัดได้จาก: `DATABASE_URL="<DATABASE_PUBLIC_URL>" node scripts/measure-cycles.js --db --last 288` ในโฟลเดอร์ `railway-gateway/` ซึ่งรายงานความยาวของแต่ละช่วง RETUNING ทางเลือกอื่นคือเช้าวันทำการ (เวลากรุงเทพฯ) ดูสดได้ง่ายกว่า แต่ไม่ทราบว่า RETUNING จะนานเท่าไร ไม่ควรทดสอบ Rollback จริงในสุดสัปดาห์เดียวกัน เพราะจะเริ่ม RETUNING รอบที่สอง

### 10.6 ลำดับงาน

| เมื่อไหร่                                                                                       | ทำอะไร                                                                                                                                    |
| :---------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| ตอนนี้จนจบ B3                                                                                   | หัวข้อ 9: สร้าง B, ตรวจ, ติดตั้ง Watchdog แบบ Log-only, ซ้อม Frozen Preset บน B ไม่แตะ A เลย                                              |
| สุดสัปดาห์ถัดไป (14–15 พ.ย.)                                                                    | สร้าง B ที่นี่ถ้ายังไม่เสร็จ (แนบ Calendar EA บน A ก่อน, ปิด B ก่อนตลาดเปิด) ไม่ซ้อมแบบแห้งสุดสัปดาห์นั้น (ตกลง 2026-11-11) ดู 10.4 ข้อ 1 |
| ตลาดเปิดหลังสร้างเสร็จ                                                                          | อุ่น Symbol Specs (ราคาสด 30 นาที), รัน Verifier พร้อมเช็กแท่งล่าสุด, รัน Collector บน Scratch DB, เฝ้า Canary                            |
| หลัง B3 (ประมาณจันทร์ 16 พ.ย. ถ้านับ 5 วันทำการเต็มตั้งแต่ 10 พ.ย.; Davin เป็นผู้ตัดสิน) และ B4 | Decision 1 แล้วซ้อมจริง หัวข้อ 10.5                                                                                                       |

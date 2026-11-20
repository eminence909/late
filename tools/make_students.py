#!/usr/bin/env python3
"""สร้าง js/students.js จากไฟล์ Excel รายชื่อนักเรียน (ไฟล์ละระดับชั้น)

วิธีใช้:
    python3 tools/make_students.py โฟลเดอร์ที่มีไฟล์xlsx js/students.js

ไฟล์ต้องมีชื่อที่ลงท้ายรูปแบบ  M.1-xxxx.xlsx ... M.6-xxxx.xlsx  (หมายเลขหลัง M. คือระดับชั้น)
อ่านเฉพาะรายชื่อหลักคอลัมน์ซ้าย (เลขที่ | เลขประจำตัว | คำนำหน้า | ชื่อ | นามสกุล)
รายชื่อที่เขียนต่อท้ายแถวทางขวา (ย้าย/ลาออก/ไม่มีตัวตน) จะไม่ถูกนำเข้า
ต้องมี openpyxl:  pip install openpyxl
"""
import glob, json, os, re, sys
import openpyxl

def main(src, out):
    rows = []
    for f in sorted(glob.glob(os.path.join(src, '*.xlsx'))):
        m = re.search(r'M\.(\d)', os.path.basename(f))
        if not m:
            continue
        level = int(m.group(1))
        ws = openpyxl.load_workbook(f, data_only=True).active
        room = None
        for r in ws.iter_rows(values_only=True):
            a = r[0]
            if isinstance(a, str):
                mm = re.search(r'ชั้นมัธยมศึกษาปีที่\s*\d\s*/\s*(\d+)', a)
                if mm:
                    room = int(mm.group(1))
                    continue
            if room and isinstance(a, (int, float)) and isinstance(r[1], (int, float)) and isinstance(r[3], str):
                name = f"{(r[2] or '').strip()}{r[3].strip()} {(r[4] or '').strip()}".strip()
                rows.append([level, room, int(a), str(int(r[1])), name])
    rows.sort(key=lambda x: (x[0], x[1], x[2]))
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write('// รายชื่อนักเรียน — [ชั้น, ห้อง, เลขที่, เลขประจำตัว, ชื่อ-สกุล]\nwindow.STUDENTS=[\n')
        fh.write(',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in rows))
        fh.write('\n];\n')
    print(f'เขียน {len(rows)} รายชื่อ → {out}')

if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])

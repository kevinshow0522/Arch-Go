"""做这个文件夹里的样本文件。内容全部虚构。

只在要改样本时才用：python3 tests/fixtures/files/make.py
需要 openpyxl、python-docx、python-pptx、pypdf、Pillow，和一个中文字体文件（下面的 FONT）。
“坏了一页.pdf”是把“规划条件.pdf”中间随意改坏几处得到的，不由这里生成；这样坏，pdf.js 会冒出没人接的错。
其他故意做坏的、特别大的文件，由 extract.test.ts 临时做。
"""
import datetime
import io
import zlib
from pathlib import Path

from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from openpyxl import Workbook
from openpyxl.styles import Font
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.util import Inches
from pypdf import PdfReader, PdfWriter

HERE = Path(__file__).parent
FONT = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'


def write_pdf(name, objects):
    """objects 从 1 号开始，每个是 bytes；1 号是目录。"""
    out = io.BytesIO()
    out.write(b'%PDF-1.5\n%\xe2\xe3\xcf\xd3\n')
    starts = []
    for number, body in enumerate(objects, 1):
        starts.append(out.tell())
        out.write(b'%d 0 obj\n' % number + body + b'\nendobj\n')
    table = out.tell()
    out.write(b'xref\n0 %d\n0000000000 65535 f \n' % (len(objects) + 1))
    for start in starts:
        out.write(b'%010d 00000 n \n' % start)
    out.write(b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objects) + 1, table))
    (HERE / name).write_bytes(out.getvalue())


def stream(data, extra=b''):
    packed = zlib.compress(data)
    return b'<< /Length %d /Filter /FlateDecode %s >>\nstream\n' % (len(packed), extra) + packed + b'\nendstream'


def song_text(lines):
    """宋体没有内嵌，文字按 GBK 编码，只有编号没有字形。"""
    rows = b''.join(b'<%s> Tj 0 -28 Td ' % line.encode('gbk').hex().encode() for line in lines)
    return b'BT /F1 16 Tf 60 760 Td ' + rows + b'ET'


def picture(lines):
    image = Image.new('L', (620, 877), 255)
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(FONT, 28)
    for index, line in enumerate(lines):
        draw.text((60, 80 + index * 50), line, fill=0, font=font)
    return image


def pdf_with(name, pages):
    """pages 里每一页是（文字行，图里的文字行），可以只有一样。"""
    font = [
        b'<< /Type /Font /Subtype /Type0 /BaseFont /SimSun /Encoding /GBK-EUC-H /DescendantFonts [4 0 R] >>',
        b'<< /Type /Font /Subtype /CIDFontType2 /BaseFont /SimSun /DW 1000 /FontDescriptor 5 0 R '
        b'/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> >>',
        b'<< /Type /FontDescriptor /FontName /SimSun /Flags 6 /FontBBox [0 -141 1000 859] /ItalicAngle 0 '
        b'/Ascent 859 /Descent -141 /CapHeight 700 /StemV 80 >>',
    ]
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b''] + font
    kids = []
    for text, image in pages:
        content = b''
        resources = b'/Font << /F1 3 0 R >>'
        if image:
            shot = picture(image)
            objects.append(stream(shot.tobytes(), b'/Type /XObject /Subtype /Image /Width %d /Height %d '
                                  b'/ColorSpace /DeviceGray /BitsPerComponent 8' % shot.size))
            resources += b' /XObject << /Im1 %d 0 R >>' % len(objects)
            content += b'q 595 0 0 842 0 0 cm /Im1 Do Q ' if not text else b'q 200 0 0 283 300 100 cm /Im1 Do Q '
        if text:
            content += song_text(text)
        objects.append(stream(content))
        objects.append(b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << %s >> /Contents %d 0 R >>'
                       % (resources, len(objects)))
        kids.append(b'%d 0 R' % len(objects))
    objects[1] = b'<< /Type /Pages /Count %d /Kids [%s] >>' % (len(kids), b' '.join(kids))
    write_pdf(name, objects)


def make_pdfs():
    pdf_with('规划条件.pdf', [
        (['云杉路地块规划条件', '容积率不大于 2.5，建筑限高 60 米。'], None),
        (['第二页 停车', '机动车停车位按每百平方米 1.2 个配置。'], ['停车位示意']),
        (None, ['附图扫描件']),
    ])
    pdf_with('扫描件.pdf', [(None, ['旧图纸 第一张']), (None, ['旧图纸 第二张'])])
    writer = PdfWriter(clone_from=PdfReader(HERE / '规划条件.pdf'))
    writer.encrypt('虚构密码123', algorithm='RC4-128')
    writer.write(HERE / '有密码.pdf')


def make_docx():
    doc = Document()
    doc.add_paragraph('云杉路社区中心')
    doc.add_heading('场地条件', 1)
    doc.add_paragraph('场地南北高差约 3 米，西侧临河。')
    table = doc.add_table(rows=2, cols=3)
    for row, cells in zip(table.rows, [['指标', '要求', '单位'], ['绿地率', '30', '%']]):
        for cell, text in zip(row.cells, cells):
            cell.text = text
    doc.add_heading('设计要求', 2)
    doc.add_paragraph('首层架空', style='List Bullet')
    doc.add_paragraph('屋顶可上人', style='List Number')
    own = doc.styles.add_style('专篇名', WD_STYLE_TYPE.PARAGRAPH)
    own.base_style = doc.styles['Heading 1']
    doc.add_paragraph('消防专篇', style='专篇名')
    doc.add_paragraph('疏散宽度按百人指标计算。')
    doc.save(HERE / '设计说明.docx')


def make_pptx():
    deck = Presentation()
    blank = deck.slide_layouts[6]

    first = deck.slides.add_slide(deck.slide_layouts[0])
    first.shapes.title.text = '云杉路社区中心 方案汇报'
    first.placeholders[1].text = '虚构项目'

    second = deck.slides.add_slide(blank)
    group = second.shapes.add_group_shape()
    group.shapes.add_textbox(0, 0, Inches(3), Inches(1)).text_frame.text = '组合里的文字：主入口朝东'
    table = second.shapes.add_table(2, 2, 0, Inches(2), Inches(4), Inches(1)).table
    for row, cells in enumerate([['分区', '面积'], ['阅览', '420']]):
        for column, text in enumerate(cells):
            table.cell(row, column).text = text
    second.notes_slide.notes_text_frame.text = '备注：先讲入口，再讲流线'

    hidden = deck.slides.add_slide(blank)
    hidden.shapes.add_textbox(0, 0, Inches(3), Inches(1)).text_frame.text = '备用方案不讲'
    hidden._element.set('show', '0')

    shot = io.BytesIO()
    picture(['只有图']).resize((155, 219)).save(shot, 'PNG')
    shot.seek(0)
    deck.slides.add_slide(blank).shapes.add_picture(shot, 0, 0)

    # 把最后一张挪到第二位，文件编号和放映顺序就不一样了
    order = deck.slides._sldIdLst
    order.insert(1, order[-1])
    deck.save(HERE / '方案汇报.pptx')


def make_xlsx():
    book = Workbook()
    sheet = book.active
    sheet.title = '指标'
    sheet.append(['经济技术指标', None, None])
    sheet.merge_cells('A1:C1')
    sheet.append(['总建筑面积', 12500.5, '㎡'])
    sheet.append(['绿地率', 0.305, None])
    sheet.append(['批复日期', datetime.date(2026, 3, 9), None])
    sheet.append(['合计', '=B2*2', None])
    sheet['B2'].number_format = '#,##0.00'
    sheet['B3'].number_format = '0.0%'
    sheet['B4'].number_format = 'yyyy"年"m"月"d"日"'
    sheet['A1'].font = Font(bold=True)
    sheet.row_dimensions[3].hidden = True
    sheet['A8'] = '隔了两行'
    spare = book.create_sheet('旧数据')
    spare['A1'] = '作废的容积率 3.0'
    spare.sheet_state = 'hidden'
    book.save(HERE / '指标表.xlsx')


def make_images():
    image = picture(['现场照片']).resize((310, 438)).convert('RGB')
    image.save(HERE / '现场照片.png')
    # 手机竖着拍的照片：像素是横的，另记了要转 90 度
    exif = Image.Exif()
    exif[0x0112] = 6
    image.rotate(90, expand=True).save(HERE / '现场照片.jpg', exif=exif, quality=60)
    image.save(HERE / '现场照片.webp', quality=60)


if __name__ == '__main__':
    make_pdfs()
    make_docx()
    make_pptx()
    make_xlsx()
    make_images()

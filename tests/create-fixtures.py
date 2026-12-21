"""Create synthetic attachments and mail without any customer data."""
import argparse
import io
from email import policy
from email.message import EmailMessage
from pathlib import Path
from zlib import compress

UBL = b"""<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
 xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
 xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
 <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
 <cbc:ID>TEST-X-01</cbc:ID><cbc:IssueDate>2026-12-09</cbc:IssueDate>
 <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
 <cac:AccountingSupplierParty><cac:Party><cac:PartyLegalEntity>
  <cbc:RegistrationName>Synthetischer Aussteller</cbc:RegistrationName>
 </cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
 <cac:AccountingCustomerParty><cac:Party><cac:PartyLegalEntity>
  <cbc:RegistrationName>Synthetischer Empfaenger</cbc:RegistrationName>
 </cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>
 <cac:LegalMonetaryTotal><cbc:PayableAmount currencyID="EUR">12.34</cbc:PayableAmount></cac:LegalMonetaryTotal>
 <cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>
  <cbc:LineExtensionAmount currencyID="EUR">12.34</cbc:LineExtensionAmount>
  <cac:Item><cbc:Name>Testposition</cbc:Name></cac:Item>
 </cac:InvoiceLine>
</Invoice>"""

CII = b"""<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
 xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
 xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
 <rsm:ExchangedDocumentContext>
  <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
 </rsm:ExchangedDocumentContext>
 <rsm:ExchangedDocument><ram:ID>TEST-Z-01</ram:ID><ram:TypeCode>380</ram:TypeCode>
  <ram:IssueDateTime><udt:DateTimeString format="102">20261209</udt:DateTimeString></ram:IssueDateTime>
 </rsm:ExchangedDocument>
 <rsm:SupplyChainTradeTransaction>
  <ram:IncludedSupplyChainTradeLineItem>
   <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
   <ram:SpecifiedTradeProduct><ram:Name>Testposition</ram:Name></ram:SpecifiedTradeProduct>
   <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
   <ram:SpecifiedLineTradeSettlement><ram:SpecifiedTradeSettlementLineMonetarySummation>
    <ram:LineTotalAmount>12.34</ram:LineTotalAmount>
   </ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
  </ram:IncludedSupplyChainTradeLineItem>
  <ram:ApplicableHeaderTradeAgreement>
   <ram:SellerTradeParty><ram:Name>Synthetischer Aussteller</ram:Name></ram:SellerTradeParty>
   <ram:BuyerTradeParty><ram:Name>Synthetischer Empfaenger</ram:Name></ram:BuyerTradeParty>
  </ram:ApplicableHeaderTradeAgreement>
  <ram:ApplicableHeaderTradeSettlement>
   <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
   <ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:DuePayableAmount>12.34</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>
  </ram:ApplicableHeaderTradeSettlement>
 </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>"""


def pdf_stream(data, fields=b''):
    return b'<< /Length %d %s >>\nstream\n' % (len(data), fields) + data + b'\nendstream'


def pdf(embed_xml=None):
    catalog = b'<< /Type /Catalog /Pages 2 0 R'
    if embed_xml:
        catalog += b' /Names << /EmbeddedFiles << /Names [(factur-x.xml) 6 0 R] >> >> /AF [6 0 R]'
    objects = [
        catalog + b' >>',
        b'<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R '
        b'/Resources << /Font << /F1 5 0 R >> >> >>',
        pdf_stream(b'BT /F1 15 Tf 55 790 Td (Synthetische Testrechnung) Tj ET'),
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ]
    if embed_xml:
        objects.extend([
            b'<< /Type /Filespec /F (factur-x.xml) /UF (factur-x.xml) '
            b'/AFRelationship /Alternative /EF << /F 7 0 R >> >>',
            pdf_stream(compress(embed_xml), b'/Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode'),
        ])
    output = io.BytesIO()
    output.write(b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')
    offsets = []
    for i, body in enumerate(objects, 1):
        offsets.append(output.tell())
        output.write(b'%d 0 obj\n' % i + body + b'\nendobj\n')
    xref = output.tell()
    output.write(b'xref\n0 %d\n0000000000 65535 f \n' % (len(offsets) + 1))
    for offset in offsets:
        output.write(b'%010d 00000 n \n' % offset)
    output.write(b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(offsets) + 1, xref))
    return output.getvalue()


def main():
    arg_parser = argparse.ArgumentParser()
    arg_parser.add_argument('directory', type=Path)
    root = arg_parser.parse_args().directory
    root.mkdir(parents=True, exist_ok=True)
    samples = [
        ('xrechnung.xml', 'xml', UBL),
        ('zugferd.pdf', 'pdf', pdf(CII)),
        ('gewoehnliche-rechnung.pdf', 'pdf', pdf()),
        ('pruefbeleg.xml', 'xml', UBL.replace(b'TEST-X-01', b'TEST-X-PRUEFUNG').replace(b'12.34', b'ungueltig')),
    ]
    message = EmailMessage(policy=policy.SMTP)
    message['From'] = 'Synthetischer Absender <sender@example.invalid>'
    message['To'] = 'Synthetischer Empfaenger <recipient@example.invalid>'
    message['Subject'] = 'ER-VFS-TEST synthetische Belege'
    message['Date'] = 'Wed, 09 Dec 2026 12:00:00 +0100'
    message['Message-ID'] = '<er-vfs-test-1@example.invalid>'
    message.set_content('Kuenstliche Daten fuer den isolierten Add-on-Test.')
    for filename, subtype, data in samples:
        (root / filename).write_bytes(data)
        message.add_attachment(data, maintype='application', subtype=subtype, filename=filename)
    message.set_boundary('erechnungsmanager-synthetic-vfs-fixture')
    (root / 'ER-VFS-TEST_Rechnungsarten.eml').write_bytes(message.as_bytes())


if __name__ == '__main__':
    main()

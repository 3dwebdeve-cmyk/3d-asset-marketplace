import base64
from io import BytesIO
from zipfile import ZIP_DEFLATED, ZipFile
from unittest.mock import patch
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIRequestFactory
from contact.services import ContactService, ContactSubmissionData, project_detail_rows, reference_zip
from contact.views import ContactSubmissionView
from contact.serializers import ContactSubmissionSerializer

PNG = b'\x89PNG\r\n\x1a\n'


def zip_of(*files, encrypted=False):
    buffer = BytesIO()
    with ZipFile(buffer, 'w', compression=ZIP_DEFLATED) as archive:
        for name, content in files:
            archive.writestr(name, content)
    data = bytearray(buffer.getvalue())
    if encrypted:  # zipfile cannot write encrypted entries, so set the flag of the first one
        data[6] |= 0x1
        data[data.find(b'PK\x01\x02') + 8] |= 0x1
    return bytes(data)


def attachment_errors(*files):
    serializer = ContactSubmissionSerializer(data={'name': 'Alex Creator', 'email': 'alex@example.com', 'subject': 'Project enquiry', 'message': 'Please render a chair.', 'attachments': list(files)})
    serializer.is_valid()
    return ' '.join(serializer.errors.get('attachments', [])) or None


class AttachmentContentTests(SimpleTestCase):
    """No virus scanner on purpose: files must be what their names say, and hide no programs."""

    def test_real_files_are_accepted(self):
        self.assertIsNone(attachment_errors(
            SimpleUploadedFile('chair.png', PNG + b'pixels'),
            SimpleUploadedFile('photo.webp', b'RIFF\x00\x00\x00\x00WEBPVP8 '),
            SimpleUploadedFile('drawing.pdf', b'%PDF-1.7\n1 0 obj << /Type /Catalog >>'),
            SimpleUploadedFile('chair.obj', b'# chair\nv 0 0 0\n'),
            SimpleUploadedFile('refs.zip', zip_of(('front.png', PNG), ('notes/specs.pdf', b'%PDF-1.4'))),
        ))

    def test_refused_files_say_why(self):
        cases = [
            (SimpleUploadedFile('chair.png', b'not an image'), 'is not really a PNG file'),
            (SimpleUploadedFile('chair.obj', b'MZ\x90\x00 program'), 'is a program'),
            (SimpleUploadedFile('specs.pdf', b'%PDF-1.7 << /OpenAction << /S /JavaScript >> >>'), 'plain PDF'),
            (SimpleUploadedFile('specs.pdf', b'%PDF-1.7 << /Type /EmbeddedFile >>'), 'plain PDF'),
            (SimpleUploadedFile('refs.zip', zip_of(('setup.exe', b'MZ'))), 'contains setup.exe'),
            (SimpleUploadedFile('refs.zip', zip_of(('inner.zip', b'PK\x05\x06'))), 'contains inner.zip'),
            (SimpleUploadedFile('refs.zip', zip_of(('chair.png', b'MZ renamed'))), 'contains a program'),
            (SimpleUploadedFile('refs.zip', zip_of(('../chair.png', PNG))), 'unsafe folder names'),
            (SimpleUploadedFile('refs.zip', zip_of(('chair.png', PNG), encrypted=True)), 'password-protected'),
            (SimpleUploadedFile('refs.zip', b'PK\x03\x04 broken'), 'not a valid ZIP'),
            (SimpleUploadedFile('specs.pdf', b'%PDF-1.7 << /S /J#61vaScript >>'), 'plain PDF'),
            (SimpleUploadedFile('refs.zip', zip_of(('inner.dat', b'PK\x03\x04 hidden archive'))), 'another archive'),
            (SimpleUploadedFile('refs.zip', zip_of(('specs.pdf', b'%PDF-1.7 << /S /JavaScript >>'))), 'scripts or attached files'),
            (SimpleUploadedFile('refs.zip', zip_of(('run.py', b'print("example")'))), 'contains run.py'),
        ]
        for upload, reason in cases:
            with self.subTest(upload.name, reason=reason):
                self.assertIn(reason, attachment_errors(upload) or '')

    @patch('contact.attachment_checks.ZIP_MAX_UNPACKED_BYTES', 1000)
    def test_zip_that_unpacks_too_large_is_refused(self):
        self.assertIn('too large when unpacked', attachment_errors(
            SimpleUploadedFile('refs.zip', zip_of(('big.png', PNG + b'\x00' * 5000))),
        ))

    def test_zip_that_lies_about_its_size_is_refused(self):
        # Python stops reading at the declared size, so forge a tiny one over a big member.
        data = bytearray(zip_of(('big.png', PNG + b'\x00' * 5_000_000)))
        central = data.find(b'PK\x01\x02')
        data[central + 24:central + 28] = (8).to_bytes(4, 'little')
        data[22:26] = (8).to_bytes(4, 'little')
        self.assertIn('sizes do not add up', attachment_errors(SimpleUploadedFile('refs.zip', bytes(data))))

    def test_checked_file_is_left_at_its_start(self):
        upload = SimpleUploadedFile('chair.png', PNG + b'pixels')
        self.assertIsNone(attachment_errors(upload))
        self.assertEqual(upload.read(), PNG + b'pixels')


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', CONTACT_ADMIN_RECIPIENTS='3dwebdeve@gmail.com')
class ContactAttachmentTests(SimpleTestCase):
    def test_upload_survives_queue_and_is_attached_to_formatted_email(self):
        content = PNG + b'reference-image-content'
        request = APIRequestFactory().post('/api/v1/contact/', {
            'name': 'Alex Creator', 'email': 'alex@example.com', 'subject': 'Hive Studio: Product renders',
            'message': 'Project: Chair renders\n\nSpecifications: <script>alert(1)</script>',
            'attachments': [SimpleUploadedFile('chair.png', content, content_type='image/png')],
        }, format='multipart')
        with patch.object(ContactSubmissionView, 'throttle_classes', []), patch('contact.services.enqueue_after_commit') as queue:
            response = ContactSubmissionView.as_view()(request)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(queue.call_count, 1)  # customer confirmation follows team delivery
        args = queue.call_args_list[0].args
        self.assertEqual(base64.b64decode(args[5][0]['content']), content)
        data = ContactSubmissionData(name=args[1], email=args[2], subject=args[3], message=args[4], attachments=args[5])
        with patch('contact.services.MailLogService.record_queued', return_value='log'), patch('contact.services.MailLogService.mark_sent'):
            ContactService.deliver(data)
        email = next(email for email in mail.outbox if email.to == ['3dwebdeve@gmail.com'])
        self.assertEqual(email.to, ['3dwebdeve@gmail.com'])
        self.assertEqual(email.reply_to, ['alex@example.com'])
        self.assertEqual(len(email.attachments), 1)
        self.assertEqual(email.attachments[0].filename, 'project-reference-files.zip')
        self.assertEqual(email.attachments[0].mimetype, 'application/zip')
        with ZipFile(BytesIO(email.attachments[0].content)) as archive:
            self.assertEqual(archive.namelist(), ['chair.png'])
            self.assertEqual(archive.read('chair.png'), content)
        self.assertIn('project-reference-files.zip', email.body)
        html = email.alternatives[0].content
        self.assertIn('Reference files (1)', html)
        self.assertIn('chair.png', html)
        self.assertIn('alex@example.com', html)
        self.assertIn('&lt;script&gt;', html)
        self.assertNotIn('<script>', html)
        self.assertIn('text-align:left', html)
        self.assertIn('PROJECT DETAILS &amp; SPECIFICATIONS', html)
        self.assertIn('scope="col"', html)
        self.assertIn('>Key</th>', html)
        self.assertIn('>Details</th>', html)
        self.assertIn('>Project</th>', html)

    def test_invalid_files_are_rejected(self):
        for files in [[SimpleUploadedFile('bad.exe', b'bad')], [SimpleUploadedFile('large.png', b'x' * (10 * 1024 * 1024 + 1))], [SimpleUploadedFile(f'{i}.png', b'x') for i in range(11)]]:
            serializer = ContactSubmissionSerializer(data={'name': 'Alex Creator', 'email': 'alex@example.com', 'subject': 'Project enquiry', 'message': 'Please render a chair.', 'attachments': files})
            self.assertFalse(serializer.is_valid())
            self.assertIn('attachments', serializer.errors)

    def test_failure_is_logged_and_raised_for_retry(self):
        data = ContactSubmissionData('Alex Creator', 'alex@example.com', 'Project enquiry', 'Please render a chair.')
        with patch('contact.services.MailLogService.record_queued', return_value='log'), patch('contact.services.MailLogService.mark_failed') as failed, patch('config.mail.EmailMultiAlternatives.send', side_effect=RuntimeError('provider down')):
            with self.assertRaises(RuntimeError):
                ContactService.deliver(data)
        failed.assert_called_once_with('log', 'main_service: provider down')

    def test_detail_rows_preserve_multiline_text_and_colons(self):
        rows = project_detail_rows('Services: Modeling\n\nProject: Chair\nTwo material variants\n\nLinks: https://example.com/model?id=1\n\nCompany: ')
        self.assertEqual(rows, [
            {'label': 'Services', 'value': 'Modeling'},
            {'label': 'Project', 'value': 'Chair\nTwo material variants'},
            {'label': 'Links', 'value': 'https://example.com/model?id=1'},
            {'label': 'Company', 'value': 'Not specified'},
        ])
        self.assertEqual(project_detail_rows('Please help with my order.'), [{'label': 'Message', 'value': 'Please help with my order.'}])

    def test_zip_preserves_all_files_and_handles_duplicate_names_safely(self):
        files = [
            {'name': '../../chair.png', 'content': base64.b64encode(b'first').decode()},
            {'name': 'chair.png', 'content': base64.b64encode(b'second').decode()},
            {'name': 'C:\\folder\\table.jpg', 'content': base64.b64encode(b'third').decode()},
        ]
        attachment = reference_zip(files)[0]
        with ZipFile(BytesIO(attachment[1])) as archive:
            self.assertEqual(archive.namelist(), ['chair.png', 'chair (2).png', 'table.jpg'])
            self.assertEqual([archive.read(name) for name in archive.namelist()], [b'first', b'second', b'third'])
        self.assertEqual(reference_zip([]), [])

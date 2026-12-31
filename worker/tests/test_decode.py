"""Run from `worker/` with `python -m unittest discover tests`."""

import io
import sys
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image, ImageFile

sys.path.insert(0, str(Path(__file__).parents[1]))
import engine


def encode(size, image_format, **options):
    buffer = io.BytesIO()
    Image.new("RGB", size).save(buffer, image_format, **options)
    return buffer.getvalue()


class DecodeTest(unittest.TestCase):
    def test_accepts_every_supported_format(self):
        for image_format in ("PNG", "JPEG", "WEBP", "BMP", "TIFF", "MPO"):
            with self.subTest(image_format):
                pixels = engine._decode_rgb_image(encode((64, 32), image_format), "Test")
                self.assertEqual(pixels.shape, (32, 64, 3))

    def test_applies_exif_rotation(self):
        exif = Image.Exif()
        exif[0x0112] = 6
        data = encode((64, 32), "JPEG", exif=exif)
        self.assertEqual(engine._decode_rgb_image(data, "Test").shape, (64, 32, 3))

    def test_refuses_oversized_images_without_decoding(self):
        data = encode((engine.MAX_IMAGE_SIDE + 1, 8), "PNG")
        with mock.patch.object(ImageFile.ImageFile, "load") as load:
            with self.assertRaisesRegex(ValueError, "Maximum supported size"):
                engine._decode_rgb_image(data, "Test")
        load.assert_not_called()

    def test_refuses_other_formats(self):
        for image_format in ("PPM", "EPS", "GIF"):
            with self.subTest(image_format):
                with self.assertRaisesRegex(ValueError, "Could not decode"):
                    engine._decode_rgb_image(encode((64, 32), image_format), "Test")


if __name__ == "__main__":
    unittest.main()

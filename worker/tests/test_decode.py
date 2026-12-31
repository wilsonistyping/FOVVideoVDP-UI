"""Run from `worker/` with `python -m unittest discover tests`."""

import io
import struct
import sys
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
from PIL import Image, ImageCms, ImageFile

sys.path.insert(0, str(Path(__file__).parents[1]))
import engine


def encode(size, image_format, **options):
    buffer = io.BytesIO()
    Image.new("RGB", size).save(buffer, image_format, **options)
    return buffer.getvalue()


def swapped_profile():
    """An sRGB profile with its red and green primaries exchanged."""
    data = bytearray(ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes())
    count = struct.unpack_from(">I", data, 128)[0]
    entries = {bytes(data[at : at + 4]): at for at in range(132, 132 + 12 * count, 12)}
    red, green = entries[b"rXYZ"], entries[b"gXYZ"]
    data[red : red + 4], data[green : green + 4] = b"gXYZ", b"rXYZ"
    return bytes(data)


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

    def decode_one_color(self, img, **options):
        buffer = io.BytesIO()
        img.save(buffer, "PNG", **options)
        return engine._decode_rgb_image(buffer.getvalue(), "Test")[0, 0]

    def test_keeps_16_bit_gray_levels(self):
        for level in (0, 64, 128, 255):
            with self.subTest(level):
                img = Image.fromarray(np.full((8, 8), level * 257, np.uint16))
                np.testing.assert_array_equal(self.decode_one_color(img), [level] * 3)

    def test_applies_the_color_profile(self):
        img = Image.new("RGB", (8, 8), (255, 0, 0))
        pixel = self.decode_one_color(img, icc_profile=swapped_profile())
        np.testing.assert_allclose(pixel, [0, 255, 0], atol=2)

    def test_ignores_a_broken_color_profile(self):
        img = Image.new("RGB", (8, 8), (200, 60, 40))
        pixel = self.decode_one_color(img, icc_profile=b"not a profile")
        np.testing.assert_array_equal(pixel, [200, 60, 40])

    def test_hides_the_color_of_clear_pixels(self):
        for alpha, expected in ((0, 0), (128, 128), (255, 255)):
            with self.subTest(alpha):
                img = Image.new("RGBA", (8, 8), (255, 255, 255, alpha))
                np.testing.assert_array_equal(self.decode_one_color(img), [expected] * 3)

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

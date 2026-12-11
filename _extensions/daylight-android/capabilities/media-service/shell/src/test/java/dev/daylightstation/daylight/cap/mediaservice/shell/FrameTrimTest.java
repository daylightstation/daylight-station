package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.junit.Test;

public class FrameTrimTest {
    private static final int GREY = 0xff353f48, PICTURE = 0xffb0a090, SLIDE = 0xff122020, WORDS = 0xffe0e0e0;

    /** A w × h still filled with {@code bg}, a {@code fill} rectangle [l, r) × [t, b) in it. */
    private static int[] still(int w, int h, int bg, int fill, int l, int t, int r, int b) {
        int[] px = new int[w * h];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) px[y * w + x] = x >= l && x < r && y >= t && y < b ? fill : bg;
        return px;
    }

    @Test public void aPictureWindowedInAGreyCardIsFound() {
        // The course's thumbnail at 160 × 90: the picture 107 × 60 in the middle.
        int[] box = FrameTrim.inner(still(160, 90, GREY, PICTURE, 27, 15, 134, 75), 160, 90);
        assertArrayEquals(new int[] { 28, 16, 133, 74 }, box);
    }

    @Test public void jpegNoiseInTheBorderIsStillTheBorder() {
        int[] px = still(160, 90, GREY, PICTURE, 27, 15, 134, 75);
        px[3] = 0xff3a4450;
        px[160 * 5 + 10] = 0xff30383f;
        assertNotNull(FrameTrim.inner(px, 160, 90));
    }

    @Test public void aFullBleedStillIsLeftWhole() {
        assertNull(FrameTrim.inner(still(160, 90, PICTURE, PICTURE, 0, 0, 0, 0), 160, 90));
    }

    @Test public void aSlideWithItsWordsOffCentreIsLeftWhole() {
        // A flat background with words up and to the left: not a window.
        assertNull(FrameTrim.inner(still(160, 90, SLIDE, WORDS, 20, 20, 153, 86), 160, 90));
    }

    @Test public void aWindowOfAnotherShapeIsLeftWhole() {
        // Centred, but a wide strip: trimming would crop it to fill a 16:9 box.
        assertNull(FrameTrim.inner(still(160, 90, SLIDE, WORDS, 20, 30, 140, 60), 160, 90));
    }

    @Test public void cornersOfDifferentColoursAreNoFrame() {
        int[] px = still(160, 90, GREY, PICTURE, 27, 15, 134, 75);
        px[0] = 0xffffffff;
        assertNull(FrameTrim.inner(px, 160, 90));
    }

    @Test public void aThinRimIsNotWorthTrimming() {
        assertNull(FrameTrim.inner(still(160, 90, GREY, PICTURE, 2, 1, 158, 89), 160, 90));
    }

    @Test public void theBoxScalesToTheFullPicture() {
        assertArrayEquals(new int[] { 126, 72, 473, 261 }, FrameTrim.scale(new int[] { 28, 16, 133, 74 }, 160, 90, 720, 405));
    }
}

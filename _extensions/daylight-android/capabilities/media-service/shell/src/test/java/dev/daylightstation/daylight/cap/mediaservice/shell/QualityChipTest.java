package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.junit.Test;

public class QualityChipTest {
    @Test public void autoReadsAuto() {
        QualityChip c = QualityChip.of(true, true, "auto", "720", false, "This phone");
        assertEquals("Auto", c.label);
        assertTrue(c.enabled);
        assertFalse(c.warn);
    }

    @Test public void aFixedChoiceReadsItsRung() {
        assertEquals("480p", QualityChip.of(true, true, "480", "480", false, "This phone").label);
    }

    /** The approved frame: an automatic step down reads "480p ↓", amber. */
    @Test public void anAutomaticStepDownIsAmberWithItsArrow() {
        QualityChip c = QualityChip.of(true, true, "auto", "480", true, "This phone");
        assertEquals("480p ↓", c.label);
        assertTrue(c.warn);
        assertTrue(c.description.contains("stepped down"));
    }

    @Test public void audioOnlyIsSaidByName() {
        assertEquals("Audio only", QualityChip.of(true, true, "audio", "audio", false, "This phone").label);
        assertEquals("delivered audio", "Audio only", QualityChip.of(true, true, "auto", "audio", false, "This phone").label);
    }

    /** A screen that does not report its quality: "Auto", not pressable, and said so. */
    @Test public void aTargetThatDoesNotReportItIsAutoAndDisabled() {
        QualityChip c = QualityChip.of(false, false, "", "", false, "Office Screen");
        assertEquals("Auto", c.label);
        assertFalse(c.enabled);
        assertFalse(c.warn);
        assertEquals("Quality, Office Screen doesn’t report it", c.description);
    }

    /** A video that announced no rungs has nothing to choose: Auto, disabled. */
    @Test public void nothingToChooseIsDisabled() {
        assertFalse(QualityChip.of(true, false, "auto", "", false, "This phone").enabled);
    }
}

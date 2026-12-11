package dev.daylightstation.daylight.shellkit;

import static org.junit.Assert.*;

import org.junit.Test;

/**
 * The lexicon (owner, 2026-12-11: "for this course" on things that are not courses): every kind's nouns, its
 * unit, its ordinal phrase and whether it plays in order, and the classifier from what the app already knows.
 */
public class LexiconTest {
    /** {kind, collection, collections, this-form, unit, units, ordinal 12 of 31, in order}. */
    private static final Object[][] TABLE = {
            { Lexicon.Kind.SHOW, "show", "shows", "this show", "episode", "episodes", "Episode 12 of 31", false },
            { Lexicon.Kind.SEASON, "season", "seasons", "this season", "episode", "episodes", "Episode 12 of 31", false },
            { Lexicon.Kind.COURSE, "course", "courses", "this course", "episode", "episodes", "Episode 12 of 31", true },
            { Lexicon.Kind.ALBUM, "album", "albums", "this album", "track", "tracks", "Track 12 of 31", false },
            { Lexicon.Kind.ARTIST, "artist", "artists", "this artist", "album", "albums", "Album 12 of 31", false },
            { Lexicon.Kind.PLAYLIST, "playlist", "playlists", "this playlist", "track", "tracks", "Track 12 of 31", false },
            { Lexicon.Kind.AUDIOBOOK, "book", "books", "this book", "part", "parts", "Part 12 of 31", true },
            { Lexicon.Kind.POEMS, "poem collection", "poem collections", "this poem collection", "poem", "poems", "Poem 12 of 31", true },
            { Lexicon.Kind.SCRIPTURE, "book", "books", "this book", "chapter", "chapters", "Chapter 12 of 31", true },
            { Lexicon.Kind.TALKS, "series", "series", "this series", "talk", "talks", "Talk 12 of 31", true },
            { Lexicon.Kind.HYMNS, "hymnbook", "hymnbooks", "this hymnbook", "hymn", "hymns", "Hymn 12 of 31", false },
            { Lexicon.Kind.READALONG, "collection", "collections", "this collection", "reading", "readings", "Reading 12 of 31", true },
            { Lexicon.Kind.MUSIC, "library", "libraries", "this library", "track", "tracks", "Track 12 of 31", false },
            { Lexicon.Kind.UNKNOWN, "collection", "collections", "this collection", "item", "items", "Item 12 of 31", false },
    };

    @Test public void everyKindHasItsWords() {
        assertEquals("the table covers every kind", Lexicon.Kind.values().length, TABLE.length);
        for (Object[] row : TABLE) {
            Lexicon.Words w = Lexicon.of((Lexicon.Kind) row[0]);
            String k = row[0].toString();
            assertEquals(k, row[1], w.collection);
            assertEquals(k, row[2], w.collections);
            assertEquals(k, row[3], w.thisCollection());
            assertEquals(k, row[4], w.unit);
            assertEquals(k, row[5], w.units);
            assertEquals(k, row[6], w.ordinal(12, 31));
            assertEquals(k, row[7], w.inOrder);
        }
    }

    @Test public void theOrdinalWithoutACountAndTheCounts() {
        assertEquals("Poem 70", Lexicon.of(Lexicon.Kind.POEMS).ordinal(70, 0));
        assertEquals("Poem 70 of 74", Lexicon.of(Lexicon.Kind.POEMS).ordinal(70, 74));
        assertEquals("1 poem", Lexicon.of(Lexicon.Kind.POEMS).count(1));
        assertEquals("74 poems", Lexicon.of(Lexicon.Kind.POEMS).count(74));
        assertEquals("1 series", Lexicon.of(Lexicon.Kind.TALKS).collectionCount(1));
        assertEquals("3 series", Lexicon.of(Lexicon.Kind.TALKS).collectionCount(3));
    }

    /** Courses and books play in order; shows, playlists and music may shuffle, and say nothing about order. */
    @Test public void theInOrderSentence() {
        assertEquals("Courses play in order", Lexicon.of(Lexicon.Kind.COURSE).inOrderNote());
        assertEquals("Books play in order", Lexicon.of(Lexicon.Kind.AUDIOBOOK).inOrderNote());
        assertEquals("Poem collections play in order", Lexicon.of(Lexicon.Kind.POEMS).inOrderNote());
        assertEquals("", Lexicon.of(Lexicon.Kind.SHOW).inOrderNote());
        assertEquals("", Lexicon.of(Lexicon.Kind.PLAYLIST).inOrderNote());
    }

    /** The settings scope names the real thing: "Kept for this poem collection", "Saved for this show". */
    @Test public void theScopeSentenceNamesTheRealThing() {
        assertEquals("Kept for this poem collection", Lexicon.of(Lexicon.Kind.POEMS).scoped("Kept"));
        assertEquals("Saved for this show", Lexicon.of(Lexicon.Kind.SHOW).scoped("Saved"));
        assertEquals("Saved for this album", Lexicon.of(Lexicon.Kind.ALBUM).scoped("Saved"));
        assertEquals("In this season", Lexicon.of(Lexicon.Kind.SEASON).inThis());
        assertEquals("In this course", Lexicon.of(Lexicon.Kind.COURSE).inThis());
        assertEquals("Open the show", Lexicon.of(Lexicon.Kind.SHOW).openThe());
    }

    /** Unknown is "collection" / "item", never "course". */
    @Test public void theUnknownFallbackIsNeverACourse() {
        Lexicon.Words w = Lexicon.of(Lexicon.Kind.UNKNOWN);
        assertEquals("collection", w.collection);
        assertEquals("item", w.unit);
        assertEquals(Lexicon.Kind.UNKNOWN, Lexicon.classify("", "", ""));
        assertEquals(Lexicon.Kind.UNKNOWN, Lexicon.classify("gizmo", null, "x:1"));
        assertSame(w, Lexicon.of(null));
        for (Lexicon.Kind k : Lexicon.Kind.values()) {
            if (k == Lexicon.Kind.COURSE) continue;
            Lexicon.Words o = Lexicon.of(k);
            for (String s : new String[] { o.collection, o.collections, o.unit, o.units, o.scoped("Kept"), o.inOrderNote() })
                assertFalse(k + ": " + s, s.toLowerCase(java.util.Locale.ROOT).contains("course"));
        }
    }

    /** The classifier: a text kind first, then the id's shape, then the library kind, then unknown. */
    @Test public void theClassifierReadsWhatTheAppKnows() {
        assertEquals(Lexicon.Kind.POEMS, Lexicon.classify("", "poem", "readalong:poetry/remedy/70"));
        assertEquals(Lexicon.Kind.POEMS, Lexicon.classify("series", "", "text:poem/remedy"));
        assertEquals(Lexicon.Kind.POEMS, Lexicon.classify("", "", "readalong:poetry/remedy/70"));
        assertEquals(Lexicon.Kind.SCRIPTURE, Lexicon.classify("scripture-book", "", "text:scripture/bom/alma"));
        assertEquals(Lexicon.Kind.SCRIPTURE, Lexicon.classify("", "scripture", ""));
        assertEquals(Lexicon.Kind.TALKS, Lexicon.classify("", "talk", ""));
        assertEquals(Lexicon.Kind.TALKS, Lexicon.classify("series", "", "text:talk/2025/10"));
        assertEquals(Lexicon.Kind.HYMNS, Lexicon.classify("", "hymn", ""));
        assertEquals(Lexicon.Kind.READALONG, Lexicon.classify("", "", "readalong:stories/one"));
        assertEquals(Lexicon.Kind.SHOW, Lexicon.classify("show", "", "plex:1"));
        assertEquals(Lexicon.Kind.SEASON, Lexicon.classify("season", "", "plex:2"));
        assertEquals(Lexicon.Kind.ALBUM, Lexicon.classify("album", "", "plex:3"));
        assertEquals(Lexicon.Kind.ARTIST, Lexicon.classify("artist", "", "plex:4"));
        assertEquals(Lexicon.Kind.PLAYLIST, Lexicon.classify("playlist", "", "plex:5"));
        assertEquals(Lexicon.Kind.AUDIOBOOK, Lexicon.classify("book", "", "plex:6"));
        assertEquals(Lexicon.Kind.AUDIOBOOK, Lexicon.classify("audiobook", "", "plex:6"));
        assertEquals(Lexicon.Kind.TALKS, Lexicon.classify("series", "", "plex:7"));
        assertEquals(Lexicon.Kind.MUSIC, Lexicon.classify("music", "", "plex:8"));
        // A named season (a course): the season's own title says so.
        assertEquals(Lexicon.Kind.COURSE, Lexicon.season("How to Talk to Kids"));
        assertEquals(Lexicon.Kind.SEASON, Lexicon.season("Season 2"));
        assertEquals(Lexicon.Kind.SEASON, Lexicon.season("Specials"));
        assertEquals(Lexicon.Kind.SEASON, Lexicon.season(""));
    }
}

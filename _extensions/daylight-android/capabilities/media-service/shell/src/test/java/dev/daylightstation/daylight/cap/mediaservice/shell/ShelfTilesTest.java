package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.List;

public class ShelfTilesTest {
    private static JSONObject it(String id, String kind, String type) throws Exception {
        return new JSONObject().put("id", id).put("kind", kind).put("type", type).put("title", "T " + id);
    }

    @Test public void pinsComeFirstAndAPinnedPlayIsNotShownTwice() throws Exception {
        JSONObject shelf = new JSONObject()
                .put("pinned", new JSONArray().put(it("plex:1", "item", "movie")))
                .put("played", new JSONArray().put(it("plex:2", "item", "movie")).put(it("plex:1", "item", "movie")));
        List<ShelfTiles.Tile> tiles = ShelfTiles.of(shelf);
        assertEquals(2, tiles.size());
        assertTrue(tiles.get(0).pinned);
        assertEquals("plex:2", tiles.get(1).id);
    }

    @Test public void aShowCarriesOnFromItsLastEpisodeAndAnAlbumQueues() throws Exception {
        JSONObject shelf = new JSONObject().put("played", new JSONArray()
                .put(it("plex:show", "collection", "show").put("lastContentId", "plex:e5"))
                .put(it("plex:album", "collection", "album")));
        List<ShelfTiles.Tile> tiles = ShelfTiles.of(shelf);
        assertEquals("play", tiles.get(0).how);
        assertEquals("plex:e5", tiles.get(0).playId);
        assertEquals("queue", tiles.get(1).how);
        assertEquals("plex:album", tiles.get(1).playId);
    }

    @Test public void atMostTwoRowsOfFour() throws Exception {
        JSONArray played = new JSONArray();
        for (int i = 0; i < 12; i++) played.put(it("plex:" + i, "item", "movie"));
        assertEquals(ShelfTiles.MAX, ShelfTiles.of(new JSONObject().put("played", played)).size());
        assertEquals(8, ShelfTiles.MAX);
    }
}

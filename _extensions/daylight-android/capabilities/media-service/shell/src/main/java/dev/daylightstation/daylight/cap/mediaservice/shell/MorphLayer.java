package dev.daylightstation.daylight.cap.mediaservice.shell;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Outline;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

/**
 * Draws MiniMorph's frames in Now playing's window: the page's background as a rounded rect behind the page, a copy
 * of the cover and of the title above it, each moved by translation and scale only (no layout per frame, so it keeps
 * the display's rate). The page itself fades (MiniMorph.Frame.content); the real cover and title hide while their
 * copies travel. {@link #end()} puts everything back.
 */
final class MorphLayer {
    private final FrameLayout host;
    private final View page;
    private final View art, title;
    private final Backdrop backdrop;
    private final ImageView cover;
    private final TextView words;
    private final MiniMorph morph;
    private final android.graphics.drawable.Drawable pageBackground;
    private final int artWas, titleWas;
    private final int[] origin = new int[2];
    /** The title's text box on the screen (its words sit in it at MiniMorph.titleFrom). */
    private final MiniMorph.Box titleBox;
    private final android.graphics.Rect clip = new android.graphics.Rect();
    private float coverCorner;

    /**
     * @param host the window's content frame (the page's parent)
     * @param page Now playing's root, faded as the morph goes
     * @param art the cover view (its drawable is copied; none: a tile of {@code tile})
     * @param title the title line (its words and type are copied)
     */
    MorphLayer(FrameLayout host, View page, View art, Drawable artDrawable, TextView title, CharSequence words, int pageColor,
               int barFill, int tile, float elevation, MiniMorph morph) {
        Context c = host.getContext();
        this.host = host;
        this.page = page;
        this.art = art;
        this.title = title;
        this.morph = morph;
        host.getLocationOnScreen(origin);
        backdrop = new Backdrop(c, pageColor, barFill);
        backdrop.setElevation(elevation);
        host.addView(backdrop, 0, new FrameLayout.LayoutParams(-1, -1));
        cover = new ImageView(c);
        cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        if (artDrawable != null && artDrawable.getConstantState() != null) cover.setImageDrawable(artDrawable.getConstantState().newDrawable().mutate());
        else cover.setBackgroundColor(tile);
        cover.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, Outline o) {
                float s = Math.max(0.01f, v.getScaleX());
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), coverCorner / s);
            }
        });
        cover.setClipToOutline(true);
        place(cover, morph.coverFrom);
        this.words = new TextView(c);
        this.words.setText(title.getText().length() > 0 ? title.getText() : words);
        TextView copy = this.words;
        // The same lines in the same place as the title (phone 383: a copy laid out start-aligned in the title's box
        // jumped left from a centred title on the drag's first frame). The copy is the title's text box (its width
        // inside the padding, its gravity, its lines), so its words sit where the title's are; it then moves by its
        // words' rect (MiniMorph.Frame.title), never by its box.
        copy.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, title.getTextSize());
        copy.setTypeface(title.getTypeface());
        copy.setTextColor(title.getCurrentTextColor());
        copy.setGravity(title.getGravity());
        copy.setMaxLines(Math.max(1, title.getMaxLines()));
        copy.setEllipsize(title.getEllipsize());
        copy.setLineSpacing(title.getLineSpacingExtra(), title.getLineSpacingMultiplier());
        copy.setLetterSpacing(title.getLetterSpacing());
        copy.setIncludeFontPadding(title.getIncludeFontPadding());
        copy.setPadding(0, 0, 0, 0);
        int[] at = new int[2];
        title.getLocationOnScreen(at);
        float boxL = at[0] + title.getTotalPaddingLeft(), boxT = at[1] + title.getTotalPaddingTop();
        float boxW = title.getWidth() - title.getTotalPaddingLeft() - title.getTotalPaddingRight();
        float boxH = title.getHeight() - title.getTotalPaddingTop() - title.getTotalPaddingBottom();
        titleBox = new MiniMorph.Box(boxL, boxT, boxL + Math.max(1, boxW), boxT + Math.max(1, boxH));
        place(copy, titleBox);
        pageBackground = page.getBackground();
        page.setBackground(null);
        artWas = art.getVisibility();
        titleWas = title.getVisibility();
        art.setVisibility(View.INVISIBLE);
        title.setVisibility(View.INVISIBLE);
        // The card is raised for its shadow; the page and the copies sit above it (a raised view draws over lower ones).
        pageZ = page.getTranslationZ();
        page.setTranslationZ(elevation + 1);
        cover.setTranslationZ(elevation + 1);
        copy.setTranslationZ(elevation + 1);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
            cover.setOutlineAmbientShadowColor(0);
            cover.setOutlineSpotShadowColor(0);
        }
    }

    private final float pageZ;

    /** Lays a copy at its start rect, once; frames then only translate and scale it from its top-left. */
    private void place(View v, MiniMorph.Box at) {
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(Math.max(1, Math.round(at.width())), Math.max(1, Math.round(at.height())));
        lp.leftMargin = Math.round(at.l) - origin[0];
        lp.topMargin = Math.round(at.t) - origin[1];
        v.setPivotX(0);
        v.setPivotY(0);
        host.addView(v, lp);
    }

    /** Shows the frame at progress {@code p} (0: the full player, 1: the mini bar). */
    void show(float p) {
        MiniMorph.Frame f = morph.at(p);
        page.setAlpha(f.content);
        float l = f.page.l - origin[0], t = f.page.t - origin[1], r = f.page.r - origin[0], b = f.page.b - origin[1];
        backdrop.set(l, t, r, b, f.pageCorner, f.fill);
        backdrop.setAlpha(f.reveal);
        // The page shows only inside the card: nothing of it is left behind over home while the card shrinks.
        clip.set(Math.round(l - page.getLeft()), Math.round(t - page.getTop()), Math.round(r - page.getLeft()), Math.round(b - page.getTop()));
        page.setClipBounds(clip);
        move(cover, morph.coverFrom, f.cover, false);
        coverCorner = f.coverCorner;
        cover.invalidateOutline();
        cover.setAlpha(f.reveal);
        // Uniform scale by the words' height; the words' top-left lands on the frame's (x, y and size continuous).
        float[] m = morph.titleMove(titleBox, f.title);
        words.setScaleX(m[0]);
        words.setScaleY(m[0]);
        words.setTranslationX(m[1]);
        words.setTranslationY(m[2]);
        // Cross-fades with the real mini title as the card reveals it.
        words.setAlpha(f.words);
    }

    private static void move(View v, MiniMorph.Box from, MiniMorph.Box to, boolean uniform) {
        float sx = from.width() <= 0 ? 1f : to.width() / from.width(), sy = from.height() <= 0 ? 1f : to.height() / from.height();
        if (uniform) sx = sy;
        v.setTranslationX(to.l - from.l);
        v.setTranslationY(to.t - from.t);
        v.setScaleX(sx);
        v.setScaleY(sy);
    }

    /** Takes the copies away and gives the page back its background, cover, title and full opacity. */
    void end() {
        host.removeView(backdrop);
        host.removeView(cover);
        host.removeView(words);
        page.setBackground(pageBackground);
        page.setClipBounds(null);
        page.setTranslationZ(pageZ);
        page.setAlpha(1f);
        art.setVisibility(artWas);
        title.setVisibility(titleWas);
    }

    /** The card: the page's background as one rounded rect with a shadow, its colour going to the bar's fill. */
    private static final class Backdrop extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF rect = new RectF();
        private final int from, to;
        private float corner;

        Backdrop(Context c, int from, int to) {
            super(c);
            this.from = from;
            this.to = to;
            paint.setColor(from);
            setOutlineProvider(new ViewOutlineProvider() {
                @Override public void getOutline(View v, Outline o) {
                    o.setRoundRect(Math.round(rect.left), Math.round(rect.top), Math.round(rect.right), Math.round(rect.bottom), corner);
                }
            });
        }

        void set(float l, float t, float r, float b, float radius, float fill) {
            rect.set(l, t, r, b);
            corner = radius;
            paint.setColor(mix(from, to, fill));
            invalidateOutline();
            invalidate();
        }

        private static int mix(int a, int b, float p) {
            int out = 0;
            for (int shift = 0; shift < 32; shift += 8) {
                int x = (a >>> shift) & 0xff, y = (b >>> shift) & 0xff;
                out |= (Math.round(x + (y - x) * p) & 0xff) << shift;
            }
            return out;
        }

        @Override protected void onDraw(Canvas canvas) { canvas.drawRoundRect(rect, corner, corner, paint); }
    }
}

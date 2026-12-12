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
    private float coverCorner;

    /**
     * @param host the window's content frame (the page's parent)
     * @param page Now playing's root, faded as the morph goes
     * @param art the cover view (its drawable is copied; none: a tile of {@code tile})
     * @param title the title line (its words and type are copied)
     */
    MorphLayer(FrameLayout host, View page, View art, Drawable artDrawable, TextView title, int pageColor, int tile, MiniMorph morph) {
        Context c = host.getContext();
        this.host = host;
        this.page = page;
        this.art = art;
        this.title = title;
        this.morph = morph;
        host.getLocationOnScreen(origin);
        backdrop = new Backdrop(c, pageColor);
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
        words = new TextView(c);
        words.setText(title.getText());
        words.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, title.getTextSize());
        words.setTypeface(title.getTypeface());
        words.setTextColor(title.getCurrentTextColor());
        words.setSingleLine(true);
        words.setEllipsize(android.text.TextUtils.TruncateAt.END);
        words.setIncludeFontPadding(title.getIncludeFontPadding());
        place(words, morph.titleFrom);
        pageBackground = page.getBackground();
        page.setBackground(null);
        artWas = art.getVisibility();
        titleWas = title.getVisibility();
        art.setVisibility(View.INVISIBLE);
        title.setVisibility(View.INVISIBLE);
    }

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
        backdrop.set(f.page.l - origin[0], f.page.t - origin[1], f.page.r - origin[0], f.page.b - origin[1], f.pageCorner);
        backdrop.setAlpha(f.reveal);
        move(cover, morph.coverFrom, f.cover, false);
        coverCorner = f.coverCorner;
        cover.invalidateOutline();
        cover.setAlpha(f.reveal);
        move(words, morph.titleFrom, f.title, true);
        words.setAlpha(f.reveal);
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
        page.setAlpha(1f);
        art.setVisibility(artWas);
        title.setVisibility(titleWas);
    }

    /** The page's background as one rounded rect. */
    private static final class Backdrop extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF rect = new RectF();
        private float corner;

        Backdrop(Context c, int color) {
            super(c);
            paint.setColor(color);
        }

        void set(float l, float t, float r, float b, float radius) {
            rect.set(l, t, r, b);
            corner = radius;
            invalidate();
        }

        @Override protected void onDraw(Canvas canvas) { canvas.drawRoundRect(rect, corner, corner, paint); }
    }
}

// SPDX-License-Identifier: AGPL-3.0-or-later

//! Video scopes: what a frame's levels and colours are, measured rather than
//! judged by eye.
//!
//! - [`histogram`] - how many pixels sit at each level, per channel and in
//!   luma, with the share clipped at either end ([`Clipping`]).
//! - [`waveform`] - level against horizontal position: one column of the
//!   scope a column band of the picture, so a bright sky reads high on the
//!   left if the sky is on the left.
//! - [`parade`] - the waveform of red, green and blue side by side, for
//!   seeing a cast: a white wall is three columns at the same height.
//! - [`vectorscope`] - every pixel's chroma as a point: grey in the middle,
//!   saturation as distance from it, hue as angle.
//!
//! Each measure has a `draw_*` that paints it as an RGBA [`Frame`] the
//! interface can show as is. All of it reads eight-bit frames as they are
//! (gamma-encoded Rec. 709) and deep frames by their channels' high bytes;
//! levels are the encoded values a colourist reads, not light.
//!
//! Ported from the CineCraft Pro camera's live monitoring (histogram,
//! waveform, parade), which measures the same things on preview frames.

use crate::frame::{Depth, Frame};

/// Levels a channel has, and rows every waveform has: eight bits.
pub const LEVELS: usize = 256;

/// At or below this level a pixel counts as crushed black.
pub const SHADOW_CLIP: u8 = 2;
/// At or above this level a pixel counts as blown white.
pub const HIGHLIGHT_CLIP: u8 = 253;

/// Rec. 709 luma from encoded RGB, in integer weights that sum to 256.
fn luma(rgb: [u8; 3]) -> u8 {
    let sum = 54 * u32::from(rgb[0]) + 183 * u32::from(rgb[1]) + 19 * u32::from(rgb[2]);
    ((sum + 128) >> 8).min(255) as u8
}

/// Calls `visit` with the position and colour of every `step`th pixel along
/// both axes, transparent pixels left out: what is not drawn is not measured.
fn each_sample(frame: &Frame, step: u32, mut visit: impl FnMut(u32, [u8; 3])) {
    let step = step.max(1);
    let stride = frame.bytes_per_pixel();
    let width = frame.width() as usize;
    let pixels = frame.pixels();
    let mut y = 0;
    while y < frame.height() {
        let row = y as usize * width * stride;
        let mut x = 0;
        while x < frame.width() {
            let at = row + x as usize * stride;
            let (rgb, alpha) = match frame.depth() {
                Depth::Eight => ([pixels[at], pixels[at + 1], pixels[at + 2]], pixels[at + 3]),
                Depth::Sixteen => (
                    [pixels[at + 1], pixels[at + 3], pixels[at + 5]],
                    pixels[at + 7],
                ),
            };
            if alpha > 0 {
                visit(x, rgb);
            }
            x += step;
        }
        y += step;
    }
}

/// How much of a picture is clipped, as shares of the pixels measured.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Clipping {
    /// The share at or below [`SHADOW_CLIP`] in luma, 0 to 1.
    pub shadows: f32,
    /// The share at or above [`HIGHLIGHT_CLIP`] in luma, 0 to 1.
    pub highlights: f32,
}

/// Pixel counts at each level, per channel and in luma.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Histogram {
    /// Red, a count a level.
    pub red: [u32; LEVELS],
    /// Green, a count a level.
    pub green: [u32; LEVELS],
    /// Blue, a count a level.
    pub blue: [u32; LEVELS],
    /// Rec. 709 luma, a count a level.
    pub luma: [u32; LEVELS],
    /// How many pixels were measured.
    pub samples: u32,
}

impl Histogram {
    /// The share of the measured pixels crushed or blown in luma. Nothing
    /// measured is nothing clipped.
    pub fn clipping(&self) -> Clipping {
        if self.samples == 0 {
            return Clipping::default();
        }
        let total = self.samples as f32;
        let low: u32 = self.luma[..=usize::from(SHADOW_CLIP)].iter().sum();
        let high: u32 = self.luma[usize::from(HIGHLIGHT_CLIP)..].iter().sum();
        Clipping {
            shadows: low as f32 / total,
            highlights: high as f32 / total,
        }
    }

    /// The tallest count in any channel or the luma: what a drawing scales
    /// its bars to.
    pub fn peak(&self) -> u32 {
        [&self.red, &self.green, &self.blue, &self.luma]
            .iter()
            .flat_map(|channel| channel.iter())
            .copied()
            .max()
            .unwrap_or(0)
    }

    /// The mean luma level, 0 to 255, or None with nothing measured.
    pub fn mean_luma(&self) -> Option<f32> {
        if self.samples == 0 {
            return None;
        }
        let sum: u64 = self
            .luma
            .iter()
            .enumerate()
            .map(|(level, count)| level as u64 * u64::from(*count))
            .sum();
        Some(sum as f32 / self.samples as f32)
    }
}

/// The histogram of every `step`th pixel along each axis of `frame`: 1
/// measures all of them, 4 a sixteenth, which on a 4K frame still counts
/// half a million.
pub fn histogram(frame: &Frame, step: u32) -> Histogram {
    let mut out = Histogram {
        red: [0; LEVELS],
        green: [0; LEVELS],
        blue: [0; LEVELS],
        luma: [0; LEVELS],
        samples: 0,
    };
    each_sample(frame, step, |_, rgb| {
        out.red[usize::from(rgb[0])] += 1;
        out.green[usize::from(rgb[1])] += 1;
        out.blue[usize::from(rgb[2])] += 1;
        out.luma[usize::from(luma(rgb))] += 1;
        out.samples += 1;
    });
    out
}

/// Which signal a waveform plots.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ScopeChannel {
    /// Rec. 709 luma.
    Luma,
    /// The red channel.
    Red,
    /// The green channel.
    Green,
    /// The blue channel.
    Blue,
}

impl ScopeChannel {
    fn of(self, rgb: [u8; 3]) -> u8 {
        match self {
            ScopeChannel::Luma => luma(rgb),
            ScopeChannel::Red => rgb[0],
            ScopeChannel::Green => rgb[1],
            ScopeChannel::Blue => rgb[2],
        }
    }

    /// The colour a drawing of this channel's trace takes.
    fn tint(self) -> [u8; 3] {
        match self {
            ScopeChannel::Luma => [150, 255, 170],
            ScopeChannel::Red => [255, 80, 70],
            ScopeChannel::Green => [80, 255, 110],
            ScopeChannel::Blue => [90, 140, 255],
        }
    }
}

/// Level against position: `columns` bands of the picture across, each a
/// column of [`LEVELS`] counts, the top row level 255.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Waveform {
    /// Which signal this traces.
    pub channel: ScopeChannel,
    /// How many columns across.
    pub columns: u32,
    /// Counts row by row from the top (level 255), `columns` a row.
    pub counts: Vec<u32>,
}

impl Waveform {
    /// The count at `column` and `level`, 0 off the scope.
    pub fn at(&self, column: u32, level: u8) -> u32 {
        if column >= self.columns {
            return 0;
        }
        let row = LEVELS - 1 - usize::from(level);
        self.counts[row * self.columns as usize + column as usize]
    }

    /// The tallest count anywhere on the scope.
    pub fn peak(&self) -> u32 {
        self.counts.iter().copied().max().unwrap_or(0)
    }
}

/// The waveform of `channel` across `columns` bands of `frame` (at most its
/// width, at least one), measuring every `step`th pixel.
pub fn waveform(frame: &Frame, columns: u32, channel: ScopeChannel, step: u32) -> Waveform {
    let columns = columns.clamp(1, frame.width().max(1));
    let mut counts = vec![0u32; columns as usize * LEVELS];
    let width = u64::from(frame.width().max(1));
    each_sample(frame, step, |x, rgb| {
        let column = (u64::from(x) * u64::from(columns) / width) as usize;
        let row = LEVELS - 1 - usize::from(channel.of(rgb));
        counts[row * columns as usize + column] += 1;
    });
    Waveform {
        channel,
        columns,
        counts,
    }
}

/// Red, green and blue waveforms of `frame`, `columns` bands each: the
/// parade, drawn side by side by [`draw_parade`].
pub fn parade(frame: &Frame, columns: u32, step: u32) -> [Waveform; 3] {
    [ScopeChannel::Red, ScopeChannel::Green, ScopeChannel::Blue]
        .map(|channel| waveform(frame, columns, channel, step))
}

/// Chroma as points: a `size` by `size` grid of counts, Cb across (blue to
/// the right), Cr up (red to the top), grey in the middle.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Vectorscope {
    /// The side of the grid.
    pub size: u32,
    /// Counts row by row from the top (most red), `size` a row.
    pub counts: Vec<u32>,
}

impl Vectorscope {
    /// The cell an encoded colour lands in, as (column, row).
    pub fn cell_of(size: u32, rgb: [u8; 3]) -> (u32, u32) {
        let [r, g, b] = rgb.map(|c| f32::from(c) / 255.0);
        let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        let cb = (0.5 + (b - y) / 1.8556).clamp(0.0, 1.0);
        let cr = (0.5 + (r - y) / 1.5748).clamp(0.0, 1.0);
        let last = (size.max(1) - 1) as f32;
        (
            (cb * last).round() as u32,
            ((1.0 - cr) * last).round() as u32,
        )
    }

    /// The tallest count in the grid.
    pub fn peak(&self) -> u32 {
        self.counts.iter().copied().max().unwrap_or(0)
    }
}

/// The vectorscope of `frame` on a `size` grid (2 to 1024), measuring every
/// `step`th pixel.
pub fn vectorscope(frame: &Frame, size: u32, step: u32) -> Vectorscope {
    let size = size.clamp(2, 1024);
    let mut counts = vec![0u32; size as usize * size as usize];
    each_sample(frame, step, |_, rgb| {
        let (x, y) = Vectorscope::cell_of(size, rgb);
        counts[y as usize * size as usize + x as usize] += 1;
    });
    Vectorscope { size, counts }
}

// ── Drawing ────────────────────────────────────────────────────────────────

/// The scope's backdrop: near black, opaque.
const BACKDROP: [u8; 4] = [14, 14, 16, 255];
/// Graticule lines.
const GRID: [u8; 4] = [60, 60, 66, 255];

/// How bright a cell with `count` of `peak` draws, 0 to 1, on a log scale
/// so a few pixels still show beside many.
fn glow(count: u32, peak: u32) -> f32 {
    if count == 0 || peak == 0 {
        return 0.0;
    }
    ((1.0 + count as f32).ln() / (1.0 + peak as f32).ln()).clamp(0.0, 1.0)
}

/// Adds `amount` of `tint` onto the pixel at `at`, saturating.
fn add(pixels: &mut [u8], at: usize, tint: [u8; 3], amount: f32) {
    for c in 0..3 {
        let lit = f32::from(pixels[at + c]) + f32::from(tint[c]) * amount;
        pixels[at + c] = lit.min(255.0) as u8;
    }
}

fn backdrop(width: u32, height: u32) -> Frame {
    let mut frame = Frame::black(width.max(1), height.max(1));
    frame.fill(BACKDROP);
    frame
}

/// Horizontal graticule at 0, 25, 50, 75 and 100 per cent of the level.
fn level_lines(frame: &mut Frame) {
    let (width, height) = (frame.width(), frame.height());
    for quarter in 0..=4 {
        let y = ((height - 1) * quarter / 4).min(height - 1);
        for x in (0..width).step_by(2) {
            frame.set_pixel(x, y, GRID);
        }
    }
}

/// The histogram drawn `width` by `height`: red, green and blue added
/// over one another (white where all three agree), the luma as a grey
/// outline over them.
pub fn draw_histogram(histogram: &Histogram, width: u32, height: u32) -> Frame {
    let mut frame = backdrop(width, height);
    level_lines(&mut frame);
    let (width, height) = (frame.width(), frame.height());
    let peak = histogram.peak().max(1) as f32;
    let bar = |count: u32| ((count as f32 / peak).sqrt() * height as f32).round() as u32;
    let stride = width as usize * 4;
    let channels: [(&[u32; LEVELS], [u8; 3]); 3] = [
        (&histogram.red, [200, 40, 40]),
        (&histogram.green, [40, 200, 60]),
        (&histogram.blue, [40, 70, 220]),
    ];
    for x in 0..width {
        let level = (x as usize * LEVELS) / width as usize;
        for (channel, tint) in channels {
            let top = height - bar(channel[level]).min(height);
            let pixels = frame.pixels_mut();
            for y in top..height {
                add(pixels, y as usize * stride + x as usize * 4, tint, 0.8);
            }
        }
        let top = height - bar(histogram.luma[level]).min(height);
        if top < height {
            frame.set_pixel(x, top, [230, 230, 230, 255]);
        }
    }
    frame
}

/// One waveform drawn into `frame` across the columns `left` to
/// `left + width`, its full height.
fn trace(frame: &mut Frame, waveform: &Waveform, left: u32, width: u32) {
    let height = frame.height();
    let stride = frame.width() as usize * 4;
    let peak = waveform.peak();
    let tint = waveform.channel.tint();
    let pixels = frame.pixels_mut();
    for x in 0..width {
        let column = (u64::from(x) * u64::from(waveform.columns) / u64::from(width.max(1))) as u32;
        for y in 0..height {
            let row = (y as usize * LEVELS) / height as usize;
            let level = (LEVELS - 1 - row) as u8;
            let amount = glow(waveform.at(column, level), peak);
            if amount > 0.0 {
                add(
                    pixels,
                    y as usize * stride + (left + x) as usize * 4,
                    tint,
                    amount,
                );
            }
        }
    }
}

/// A waveform drawn `width` by `height`, level 255 at the top, with
/// graticule lines at each quarter.
pub fn draw_waveform(waveform: &Waveform, width: u32, height: u32) -> Frame {
    let mut frame = backdrop(width, height);
    level_lines(&mut frame);
    let width = frame.width();
    trace(&mut frame, waveform, 0, width);
    frame
}

/// The parade drawn `width` by `height`: red, green and blue in three
/// panels side by side with a gap between.
pub fn draw_parade(parade: &[Waveform; 3], width: u32, height: u32) -> Frame {
    let mut frame = backdrop(width, height);
    level_lines(&mut frame);
    let width = frame.width();
    let gap = (width / 60).max(1);
    let panel = width.saturating_sub(gap * 2) / 3;
    if panel == 0 {
        return frame;
    }
    for (n, waveform) in parade.iter().enumerate() {
        trace(&mut frame, waveform, n as u32 * (panel + gap), panel);
    }
    frame
}

/// The vectorscope drawn `size` by `size`: the points over a graticule of
/// a 75 per cent saturation ring, cross hairs, and the skin-tone line.
pub fn draw_vectorscope(scope: &Vectorscope, size: u32) -> Frame {
    let size = size.max(2);
    let mut frame = backdrop(size, size);
    let centre = (size - 1) as f32 / 2.0;
    // Cross hairs.
    for t in (0..size).step_by(2) {
        frame.set_pixel(t, centre as u32, GRID);
        frame.set_pixel(centre as u32, t, GRID);
    }
    // A ring at the chroma of a 75 per cent primary.
    let (rx, ry) = Vectorscope::cell_of(size, [191, 0, 0]);
    let radius = ((rx as f32 - centre).powi(2) + (ry as f32 - centre).powi(2)).sqrt();
    for step in 0..720 {
        let angle = step as f32 * std::f32::consts::PI / 360.0;
        let x = centre + radius * angle.cos();
        let y = centre + radius * angle.sin();
        if x >= 0.0 && y >= 0.0 {
            frame.set_pixel(x.round() as u32, y.round() as u32, GRID);
        }
    }
    // The skin-tone line: where every complexion's hue falls.
    let (sx, sy) = Vectorscope::cell_of(size, [224, 172, 140]);
    let (dx, dy) = (sx as f32 - centre, sy as f32 - centre);
    let length = (dx * dx + dy * dy).sqrt().max(1e-3);
    for t in 0..(size / 2) {
        let x = centre + dx / length * t as f32;
        let y = centre + dy / length * t as f32;
        if x >= 0.0 && y >= 0.0 {
            frame.set_pixel(x.round() as u32, y.round() as u32, [120, 90, 60, 255]);
        }
    }
    // The points, each cell's own position on the grid scaled to the size.
    let peak = scope.peak();
    let stride = size as usize * 4;
    let pixels = frame.pixels_mut();
    for y in 0..size {
        let row = (u64::from(y) * u64::from(scope.size) / u64::from(size)) as usize;
        for x in 0..size {
            let column = (u64::from(x) * u64::from(scope.size) / u64::from(size)) as usize;
            let amount = glow(scope.counts[row * scope.size as usize + column], peak);
            if amount > 0.0 {
                add(
                    pixels,
                    y as usize * stride + x as usize * 4,
                    [140, 255, 160],
                    amount,
                );
            }
        }
    }
    frame
}

#[cfg(test)]
mod tests {
    use super::*;

    fn solid(width: u32, height: u32, rgba: [u8; 4]) -> Frame {
        let mut frame = Frame::black(width, height);
        frame.fill(rgba);
        frame
    }

    #[test]
    fn a_flat_grey_lands_in_one_bin_of_every_channel() {
        let h = histogram(&solid(8, 4, [128, 128, 128, 255]), 1);
        assert_eq!(h.samples, 32);
        assert_eq!(h.red[128], 32);
        assert_eq!(h.green[128], 32);
        assert_eq!(h.blue[128], 32);
        assert_eq!(h.luma[128], 32);
        assert_eq!(h.peak(), 32);
        assert_eq!(h.mean_luma(), Some(128.0));
        assert_eq!(h.clipping(), Clipping::default());
    }

    #[test]
    fn luma_weights_are_rec_709_and_white_stays_white() {
        assert_eq!(luma([255, 255, 255]), 255);
        assert_eq!(luma([0, 0, 0]), 0);
        // Green carries most of the light, blue least.
        assert!(luma([0, 255, 0]) > luma([255, 0, 0]));
        assert!(luma([255, 0, 0]) > luma([0, 0, 255]));
        assert_eq!(luma([0, 255, 0]), 182);
    }

    #[test]
    fn clipping_counts_crushed_and_blown_shares() {
        let mut frame = solid(4, 1, [255, 255, 255, 255]);
        frame.set_pixel(0, 0, [0, 0, 0, 255]);
        frame.set_pixel(1, 0, [100, 100, 100, 255]);
        let clip = histogram(&frame, 1).clipping();
        assert!((clip.shadows - 0.25).abs() < 1e-6);
        assert!((clip.highlights - 0.5).abs() < 1e-6);
    }

    #[test]
    fn transparent_pixels_are_not_measured() {
        let mut frame = solid(2, 1, [200, 10, 10, 255]);
        frame.set_pixel(1, 0, [0, 0, 0, 0]);
        let h = histogram(&frame, 1);
        assert_eq!(h.samples, 1);
        assert_eq!(h.red[200], 1);
        assert!(
            histogram(&Frame::transparent(3, 3), 1)
                .mean_luma()
                .is_none()
        );
    }

    #[test]
    fn a_step_measures_a_grid_of_the_pixels() {
        let h = histogram(&solid(8, 8, [50, 50, 50, 255]), 4);
        assert_eq!(h.samples, 4);
    }

    #[test]
    fn a_waveform_puts_a_bright_left_half_high_on_the_left() {
        let mut frame = solid(4, 2, [20, 20, 20, 255]);
        for y in 0..2 {
            for x in 0..2 {
                frame.set_pixel(x, y, [240, 240, 240, 255]);
            }
        }
        let wave = waveform(&frame, 2, ScopeChannel::Luma, 1);
        assert_eq!(wave.columns, 2);
        assert_eq!(wave.at(0, 240), 4);
        assert_eq!(wave.at(1, 20), 4);
        assert_eq!(wave.at(0, 20), 0);
        assert_eq!(wave.at(9, 20), 0);
        assert_eq!(wave.peak(), 4);
    }

    #[test]
    fn a_waveform_never_has_more_columns_than_the_picture() {
        let wave = waveform(&solid(3, 3, [1, 2, 3, 255]), 500, ScopeChannel::Red, 1);
        assert_eq!(wave.columns, 3);
        assert_eq!(wave.counts.len(), 3 * LEVELS);
    }

    #[test]
    fn a_parade_shows_a_cast_as_uneven_columns() {
        let p = parade(&solid(4, 4, [200, 120, 60, 255]), 4, 1);
        assert_eq!(p[0].channel, ScopeChannel::Red);
        assert_eq!(p[0].at(0, 200), 4);
        assert_eq!(p[1].at(0, 120), 4);
        assert_eq!(p[2].at(0, 60), 4);
    }

    #[test]
    fn grey_sits_in_the_middle_of_the_vectorscope() {
        let scope = vectorscope(&solid(4, 4, [90, 90, 90, 255]), 65, 1);
        assert_eq!(scope.counts[32 * 65 + 32], 16);
        assert_eq!(scope.peak(), 16);
    }

    #[test]
    fn red_points_up_and_blue_points_right() {
        let (rx, ry) = Vectorscope::cell_of(101, [255, 0, 0]);
        let (bx, by) = Vectorscope::cell_of(101, [0, 0, 255]);
        assert!(ry < 50, "red is above the centre: {ry}");
        assert!(rx < 50, "red leans away from blue: {rx}");
        assert!(bx > 50, "blue is right of the centre: {bx}");
        assert!(by > 40, "blue sits low: {by}");
    }

    #[test]
    fn a_deep_frame_is_read_by_its_high_bytes() {
        // One pixel, sixteen bits a channel, little-endian: high bytes 10, 20, 30, 255.
        let pixels = vec![0, 10, 0, 20, 0, 30, 0, 255];
        let frame = Frame::from_rgba64(1, 1, pixels, crate::frame::Signal::Sdr).expect("a frame");
        let h = histogram(&frame, 1);
        assert_eq!((h.red[10], h.green[20], h.blue[30]), (1, 1, 1));
    }

    #[test]
    fn every_drawing_has_the_size_asked_for_and_is_opaque() {
        let frame = solid(16, 9, [180, 90, 40, 255]);
        let h = histogram(&frame, 1);
        let drawn = [
            draw_histogram(&h, 64, 32),
            draw_waveform(&waveform(&frame, 16, ScopeChannel::Luma, 1), 64, 32),
            draw_parade(&parade(&frame, 16, 1), 64, 32),
        ];
        for d in &drawn {
            assert_eq!((d.width(), d.height()), (64, 32));
            assert!(d.pixels().chunks_exact(4).all(|p| p[3] == 255));
        }
        let v = draw_vectorscope(&vectorscope(&frame, 64, 1), 48);
        assert_eq!((v.width(), v.height()), (48, 48));
    }

    #[test]
    fn a_waveform_drawing_lights_the_level_it_measured() {
        let frame = solid(8, 8, [255, 255, 255, 255]);
        let drawn = draw_waveform(&waveform(&frame, 8, ScopeChannel::Luma, 1), 8, 256);
        // Level 255 is the top row; it is lit, the bottom is not.
        let top = drawn.pixel(3, 0).expect("in bounds");
        let bottom = drawn.pixel(3, 200).expect("in bounds");
        assert!(top[1] > 200, "{top:?}");
        assert!(bottom[1] < 100, "{bottom:?}");
    }

    #[test]
    fn drawing_an_empty_measure_does_not_panic() {
        let empty = histogram(&Frame::transparent(2, 2), 1);
        let _ = draw_histogram(&empty, 1, 1);
        let _ = draw_vectorscope(&vectorscope(&Frame::transparent(2, 2), 2, 1), 2);
        let _ = draw_parade(&parade(&Frame::transparent(2, 2), 2, 1), 2, 2);
    }
}

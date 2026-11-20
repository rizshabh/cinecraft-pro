# Known limitations (Stage 102)

1. **Never built or run.** No Android/iOS compile, no device test has occurred. Use `.github/workflows` to produce the first builds.
2. Kotlin/Swift/Metal type- and link-correctness unverified.
3. Frame data crosses the JS bridge as base64; expect low export throughput, high memory use, especially at 4K. No zero-copy claim is made.
4. Mask tracking is manual keyframing only. No optical flow / computer vision.
5. Audio tracks are not played back in the editor preview.
6. Android: HDR recording unsupported. iOS: live audio meter unavailable; OIS not independently controllable.
7. Export queue and output validator exist as tested TypeScript but are NOT connected to the export UI, and there is no native file probe, thermal-state source, or background-interruption recovery feeding them.
8. No crash reporting or structured logging.
9. Accessibility, onboarding, templates, storage manager, settings screen: not implemented or not audited.
10. Dependency `react-native-document-picker` is deprecated upstream.
11. Static release checks are configuration checks, not build or security evidence.

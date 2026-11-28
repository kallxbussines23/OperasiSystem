# NexOS contributor instructions

## Project scope
NexOS is a browser-based mobile OS-style simulator. It is not Android and does not execute native APK files. Its installable application format is the custom `.napp` ZIP archive.

## Anti-Slop — During mode
Apply the repository's Anti-Slop rules while building, not only during a final audit.
- Do not invent a visual identity, palette, typography, or motion language. Ask the product owner for a design direction before implementing or restyling UI.
- Prefer clear, useful interfaces over decoration. Every visual effect must serve a stated purpose.
- Build mobile-first and verify responsive behavior at narrow widths.
- Interactive controls must work; do not ship dead links or fake actions.
- Include loading, empty, and error states where data is loaded or changed.
- Maintain keyboard access, visible focus, and WCAG AA contrast.
- Ask before creating bespoke visual assets; use neutral placeholders until approved.
- Do not claim a build or test passed unless it was actually run and observed.

## Engineering
- Validate all untrusted NAPP archive paths and manifest fields.
- Treat NAPP code as untrusted. Run apps in an isolated iframe with the narrowest practical sandbox permissions.
- Keep app storage partitioned by app ID.
- Never grant permissions silently.
- Keep modules small, typed, and testable.
- Do not use brittle external string-replacement scripts to edit source files.

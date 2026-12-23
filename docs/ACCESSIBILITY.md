# Accessibility

The web app aims for [WCAG 2.2 Level AA](https://www.w3.org/TR/WCAG22/).
It has **not** been independently audited and conformance is not claimed.
Model-generated responses, uploaded documents, and the bundled Markdown and PDF
viewers also need review.

The chat UI provides a labelled message field and send button, keyboard input
instructions, visible focus styles, a skip link, conversation landmarks, and
screen-reader status messages. It avoids sticky controls that can obscure focus
and respects reduced-motion preferences for its loading and scrolling effects.
These changes require browser and assistive-technology verification.

## Firefox and Orca regression check

1. Use Firefox with Orca and note their versions. With keyboard only, use the skip link and reach the **Message** field and **Send** button. Check that focus is visible and the field label and instructions are spoken.
2. Select **Search documents** and ask a question with a known answer in a Markdown document. After sending, leave focus in the composer and record whether Orca announces **Response complete**. Then use browse navigation and record separately whether Orca can read the reply. The app announces completion; it does not announce every streamed token.
3. Open the citation by keyboard, read the document heading and source text, and close the tab. Check that focus returns to the citation. Repeat the core flow at 200% zoom and check reflow at 320 CSS pixels.

The [automated Chromium smoke test](../tests/blazor-smoke/README.md) verifies the chat and citation workflow, not Orca speech or WCAG conformance.

## Exact tested environment

The exact versions present in the test environment are Ubuntu 26.04.1 LTS, Firefox 162.0.2 Snap, and Chromium 159.0.8154.112 Snap. The screen reader name and version were NOT RECORDED. Keyboard-only navigation and zoom reflow checks were not performed as part of this audit; their results are NOT RECORDED. The Firefox restart procedure noted during earlier testing is specific to that environment and is not a general requirement.

These results are manual observations only. They are not an automated WCAG audit and they do not establish WCAG 2.2 AA conformance. Conformance is not claimed.

## Reported manual check

On 2026-12-22, a user reported that a screen reader worked in Firefox on Ubuntu at 200% and 400% zoom. Screen-reader and browser versions and the individual interactions were not recorded. This observation does not replace the regression checks above or establish WCAG conformance.

## Pre-release checks

- [ ] Run an automated accessibility scan on the chat, error states, citation
  links, and both document viewers.
- [ ] Navigate the entire application with keyboard only, including citations,
  error dismissal, new chat, and messages generated while focus is elsewhere.
- [ ] Test screen-reader announcements and navigation with supported
  browser/screen-reader combinations.
- [ ] Verify contrast, visible focus, target sizes, and reflow at 200% text
  resize and a 320 CSS pixel viewport, including long generated content.
- [ ] Test high-contrast and reduced-motion settings.
- [ ] Review uploaded documents and generated responses for accessibility.
- [ ] Record tested versions, failures, and any fixes; repeat checks after UI changes.

For repository documentation, contributors should use descriptive headings and
link text, label images, and provide text alternatives for diagrams.

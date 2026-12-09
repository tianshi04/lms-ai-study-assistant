/**
 * Visualization design guidelines injected into `learnAgent`'s `generateSandboxedUi` tool.
 * Tailored for the narrow ~360–420px LMS Course Player AI sidebar and Academic Calm aesthetics.
 */
export const LEARN_VISUALIZATION_DESIGN_SKILL = `
Design interactive educational visualizations for a narrow learning sidebar (width ~360-420px):
- Layout: Always fit 100% width with zero horizontal overflow (\`box-sizing: border-box\`, \`max-width: 100%\`, compact padding \`12px\`). Keep total height concise (\`initialHeight\` between 320 and 440).
- Aesthetic (Academic Calm): Clean white/soft-slate surface (\`#ffffff\` card on \`#f8fafc\`), crisp dark slate text (\`#0f172a\`), muted secondary labels (\`#475569\`), primary accent blue (\`#2563eb\`), emerald for positive/converged (\`#059669\`), rose for loss/error (\`#e11d48\`), subtle \`1px solid #e2e8f0\` borders, rounded corners (\`12px\`), system sans-serif font (\`system-ui, -apple-system, sans-serif\`).
- Interactivity: Provide 1-3 clear controls (range sliders, play/step/reset buttons, or preset chips) that update the visualization live with numeric readouts.
- Charts & Diagrams: Prefer lightweight inline SVG or HTML5 Canvas (zero external failure risk). Only load Chart.js via CDN when a standard statistical chart clearly benefits.
- Language: Write all titles, axis labels, legends, tooltips, and control labels in concise, natural Vietnamese.
- Self-contained: Never rely on external images or network APIs. Ensure all JS executes cleanly without console errors.
`.trim();

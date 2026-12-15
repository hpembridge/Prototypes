# 00-INTAKE
A tool for collecting project information from clients

## Project Philosophy

This project is a rapid HTML/CSS/JavaScript prototype.

Priorities (highest to lowest):

1. UI clarity
2. Maintainability
3. UX polish
4. Performance
5. Code golf (using fewer lines or characters) is never a priority over readability.
## Coding Standards

Avoid introducing frameworks or build tools.

Reuse existing CSS variables and utility classes whenever possible.

When adding new functionality:
- Keep JavaScript modular.
- Prefer data attributes over hard-coded selectors.
- Keep HTML semantic.
- Preserve keyboard accessibility.

Do not reorganize the project structure unless explicitly requested.

- Before introducing a new pattern, look for an existing implementation in the project and follow it.
- Prefer extending existing components over creating new ones.
- If a similar component already exists, modify or reuse it rather than creating a parallel implementation.
- Cache DOM queries when reused.
- Prefer data-* attributes for JavaScript hooks over styling classes.
- Avoid inline event handlers. Attach event listeners from JavaScript.
- Avoid !important unless absolutely necessary. 
- Use Flexbox and Grid before absolute positioning.
- When unsure, preserve consistency with the existing codebase instead of introducing a new pattern.
## UI Conventions
- pull semantic color tokens from design-tokens.css wherever possible
- avoid inline styling
- All spacing uses an 8px system, 4px when necessary
- Use Font Awesome icons when an appropriate icon already exists. Prefer consistency over finding a more visually interesting icon.
	- kit: `<script src="https://kit.fontawesome.com/da08280601.js" crossorigin="anonymous"></script>`
	- use fa-regular on light backgrounds, fa-solid on dark
	- common icons for common actions
		- delete: `<i class="fa-regular fa-trash-can"></i>`
		- edit: `<i class="fa-regular fa-pen"></i>`
		- chevrons for denoting direction
			- fa-regular fa-chevron-up
			- fa-regular fa-chevron-down
			- fa-regular fa-chevron-left
			- fa-regular fa-chevron-right
- checkbox click target should include the label
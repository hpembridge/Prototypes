when you click a gate-pill, that format is selected

when a format is selected, replace the checkmark in gate-chosen with the corresponding format-icon. the text should read "is a card", etc

then the conditional questions should show for each format

use the current visualization logic to provide a preview window with folded/flat view

- card
	- w" x h" inputs
	- suggestions:
		- 5.5 x 8.5
		- 8.5 x 11
		- 8.5 x 14
		- 4.25 x 11
		- 4.25 x 14
		- 11 x 17
	- landscape / portrait single select button - should update suggested sizes and anything in the inputs
		- `<i class="fa-regular fa-image-landscape"></i>`
		- `<i class="fa-regular fa-image-portrait"></i>`
	- 1-sided / 2-sided single select button
		- /Users/HealeyP/Desktop/Prototypes/Platinum/00-INTAKE/icons
- trifold and gatefold both lead to the same question set.
	- sub-options
		- brochure
		- brochure--short panel
		- gatefold
		- other
			- free text textarea
	- folded size w" x h" inputs
	- landscape / portrait single select button - should update suggested sizes and anything in the inputs
	- suggestions:
		- Carryout — 3.69x8.5
		- Table Menu — 6x12
	- if short panel is selected, also need an input for short panel width
			- default to half panel size
- Booklet and bifold (lets rename bifold to folder) should lead to the same question set
	- folded size w" x h" inputs
	- landscape / portrait single select button - should update suggested sizes and anything in the inputs
	- suggestions:
		- 5.5 x 8.5
		- 8.5 x 11
	- views input
		- if folder was clicked, default to 4
		- views input value must always be divisible by 4
		- if they have more than 4, the format changes to booklet
		- 4 views is a always a folder
		- visualization could look something like this: https://www.figma.com/design/CXuaacKXgDo4mhBI3EXZYk/Untitled?node-id=53-97&t=H9STLBclawMRFS1W-4
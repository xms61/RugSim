## Summary
<!-- What changed and why, in two or three sentences. Link the exec plan if there is one, and write "Closes #<n>" for the ticket it finishes. -->

## Verification
<!-- The commands you ran and their result, for example: `npm run verify` passed. -->

## Risk
<!-- Can a revert undo this? Name anything it can't: a data migration, deleted data, a published API, a sent message. What outside the diff could break, and how did you check the one fact that makes the change safe? -->

## Checks
- [ ] `npm run verify` passes
- [ ] Docs that describe changed behavior are updated, with a new `last-verified`
- [ ] Exec plan progress and decision log updated, or the plan moved to `completed/` (if the work has one; a ticket's pull request updates only the decision log)
- [ ] No secrets, `.env` files or `docs/scratch/` staged

## Human review
<!-- What a person checked by hand, and which changes still need a human reviewer (REVIEW.md lists them). Who wrote the change is already in the commits and the agent's own attribution; don't restate it here. -->

## Not checked
<!-- Anything you could not verify, and why. Write "nothing" if everything was checked. -->

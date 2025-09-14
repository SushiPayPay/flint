import chalk from 'chalk';
import { TContext } from '../../lib/context';
import { ExitFailedError, KilledError } from '../../lib/errors';
import { syncPrInfo } from '../sync_pr_info';

export async function validateBranchesToSubmit(
  branchNames: string[],
  context: TContext
): Promise<string[]> {
  const syncPrInfoPromise = syncPrInfo(branchNames, context);

  let filteredBranchNames: string[];
  try {
    validateBaseRevisions(branchNames, context);
    filteredBranchNames = await validateNoEmptyBranches(branchNames, context);
  } catch (err) {
    try {
      await syncPrInfoPromise;
    } catch {
      // pass
    }
    throw err;
  }

  await syncPrInfoPromise;
  await validateNoMergedOrClosedBranches(filteredBranchNames, context);
  return filteredBranchNames;
}

async function validateNoMergedOrClosedBranches(
  branchNames: string[],
  context: TContext
): Promise<void> {
  const mergedOrClosedBranches = branchNames.filter((b) =>
    ['MERGED', 'CLOSED'].includes(context.engine.getPrInfo(b)?.state ?? '')
  );
  if (mergedOrClosedBranches.length === 0) {
    return;
  }

  const hasMultipleBranches = mergedOrClosedBranches.length > 1;
  context.splog.tip(
    'You can use `gt repo sync` to find and delete all merged/closed branches automatically and rebase their children.'
  );

  context.splog.warn(
    `PR${hasMultipleBranches ? 's' : ''} for the following branch${
      hasMultipleBranches ? 'es have' : ' has'
    } already been merged or closed:`
  );

  mergedOrClosedBranches.forEach((b) =>
    context.splog.warn(`▸ ${chalk.reset(b)}`)
  );

  context.splog.newline();
  if (!context.interactive) {
    throw new ExitFailedError(`Aborting non-interactive submit.`);
  }

  const response = await context.prompts({
    type: 'select',
    name: 'empty_branches_options',
    message: `How would you like to proceed?`,
    choices: [
      {
        title: `Abort command and delete or rename ${
          hasMultipleBranches ? 'these branches' : 'this branch'
        }.`,
        value: 'abort',
      },
      {
        title: `Create new PRs for the branch${
          hasMultipleBranches ? 'es' : ''
        } and continue.`,
        value: 'continue',
      },
    ],
  });
  if (response.empty_branches_options === 'abort') {
    throw new KilledError();
  }
  branchNames.map((branchName) => context.engine.clearPrInfo(branchName));
  context.splog.newline();
}

// We want to ensure that for each branch, either:
// 1. Its parent is trunk
// 2. We are submitting its parent before it and it does not need restacking
// 3. Its base matches the existing head for its parent's PR
function validateBaseRevisions(branchNames: string[], context: TContext): void {
  const validatedBranches = new Set<string>();
  for (const branchName of branchNames) {
    const parentBranchName = context.engine.getParentPrecondition(branchName);
    if (context.engine.isTrunk(parentBranchName)) {
      if (!context.engine.isBranchFixed(branchName)) {
        context.splog.info(
          `Note that ${chalk.yellow(
            branchName
          )} has fallen behind trunk. You may encounter conflicts if you attempt to merge it.`
        );
      }
    } else if (validatedBranches.has(parentBranchName)) {
      if (!context.engine.isBranchFixed(branchName)) {
        throw new ExitFailedError(
          [
            `You are trying to submit at least one branch that has not been restacked on its parent.`,
            `To resolve this, check out ${chalk.yellow(
              branchName
            )} and run ${chalk.cyan(`gt upstack restack`)}.`,
          ].join('\n')
        );
      }
    } else {
      if (!context.engine.branchMatchesRemote(parentBranchName)) {
        throw new ExitFailedError(
          [
            `You are trying to submit at least one branch whose base does not match its parent remotely, without including its parent.`,
            `You may want to use ${chalk.cyan(
              `gt stack submit`
            )} to ensure that the ancestors of ${chalk.yellow(
              branchName
            )} are included in your submission.`,
          ].join('\n')
        );
      }
    }
    validatedBranches.add(branchName);
  }
}

export async function validateNoEmptyBranches(
  branchNames: string[],
  context: TContext
): Promise<string[]> {
  const emptyBranches = branchNames.filter(context.engine.isBranchEmpty);
  if (emptyBranches.length === 0) {
    return branchNames;
  }

  // Filter out empty branches that don't have existing PRs
  const emptyBranchesWithoutPRs = emptyBranches.filter(
    (branchName) => !context.engine.getPrInfo(branchName)?.number
  );

  // Skip empty branches without PRs (don't create PRs for them)
  if (emptyBranchesWithoutPRs.length > 0) {
    context.splog.info(
      `Skipping empty branches${
        emptyBranchesWithoutPRs.length > 1 ? 'es' : ''
      } without existing PRs:`
    );
    emptyBranchesWithoutPRs.forEach((b) =>
      context.splog.info(`▸ ${chalk.reset(b)}`)
    );
  }

  // Return only branches that should continue (exclude empty branches without PRs)
  // Empty branches WITH existing PRs will continue through normal flow and get updated
  return branchNames.filter(
    (branchName) => !emptyBranchesWithoutPRs.includes(branchName)
  );
}

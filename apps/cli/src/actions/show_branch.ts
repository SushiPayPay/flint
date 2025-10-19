import chalk from 'chalk';
import { TContext } from '../lib/context';

export async function showBranchInfo(
  branchName: string,
  opts: { patch: boolean; diff: boolean; body: boolean },
  context: TContext
): Promise<void> {
  const output = getBranchInfo({ branchName }, context);

  const parentBranchName = context.engine.getParent(branchName);
  if (parentBranchName) {
    output.push(`${chalk.cyan('Parent')}: ${parentBranchName}`);
  }

  const children = context.engine.getChildren(branchName);
  if (children.length) {
    output.push(`${chalk.cyan('Children')}:`);
    output.concat(children.map((c) => `▸ ${c}`));
  }

  const body = opts.body && context.engine.getPrInfo(branchName)?.body;
  if (body) {
    output.push('');
    output.push(body);
  }

  output.push('');
  output.push(context.engine.showCommits(branchName, opts.patch && !opts.diff));

  if (opts.diff) {
    output.push('');
    output.push(context.engine.showDiff(branchName));
  }

  context.splog.page(output.join('\n'));
}

export function getBranchInfo(
  args: {
    branchName: string;
    displayAsCurrent?: boolean;
    showCommitNames?: 'STANDARD' | 'REVERSE';
  },
  context: TContext
): string[] {
  const prInfo = context.engine.isTrunk(args.branchName)
    ? undefined
    : context.engine.getPrInfo(args.branchName);

  const prNumber = prInfo?.number ? chalk.yellow(`[#${prInfo.number}]`) : '';
  const branchInfoLines = [
    `${
      args.displayAsCurrent
        ? chalk.red(`${args.branchName}`)
        : chalk.cyan(args.branchName)
    } ${prNumber} ${
      context.engine.isBranchFixed(args.branchName)
        ? ''
        : chalk.yellow(`(needs restack)`)
    }`.trim(),
    `${chalk.dim(
      context.engine.getAllCommits(args.branchName, 'COMMITTER_DATE')[0] ?? ''
    )}`,
    ...(args.showCommitNames
      ? getCommitLines(
          args.branchName,
          args.showCommitNames === 'REVERSE',
          context
        )
      : []),
  ];

  return prInfo?.state === 'MERGED' || prInfo?.state === 'CLOSED'
    ? branchInfoLines.map((line) => chalk.dim.gray(line))
    : branchInfoLines;
}

function getCommitLines(
  branchName: string,
  reverse: boolean,
  context: TContext
) {
  const allLines = context.engine
    .getAllCommits(branchName, 'READABLE')
    .map((line) => {
      // Replace " - " with ": " in the commit format
      const formatted = line.replace(' - ', ': ');
      const truncated =
        formatted.length > 30 ? `${formatted.substring(0, 30)}...` : formatted;
      return chalk.gray(truncated);
    });

  const orderedLines = reverse ? allLines.reverse() : allLines;

  if (orderedLines.length > 3) {
    const remaining = orderedLines.length - 3;
    return [...orderedLines.slice(0, 3), chalk.gray(`[${remaining} more]`)];
  }

  return orderedLines;
}

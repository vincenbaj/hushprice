// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

// Stand-ins for Zama's USDCMock and cUSDCMock, for tests and practice mode only.
// They have just the functions this project uses. The fork test uses the real ones.

/// A normal, public dollar that anyone can create for free.
contract TestDollar {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

interface IReceiver {
    function onConfidentialTransferReceived(address operator, address from, euint64 amount, bytes calldata data)
        external
        returns (ebool);
}

/// The encrypted dollar: balances and amounts are secret.
contract ConfidentialTestDollar is ZamaMultiChainConfig {
    TestDollar public immutable underlying;
    mapping(address => euint64) public confidentialBalanceOf;

    constructor(TestDollar _underlying) {
        underlying = _underlying;
    }

    /// Turn normal dollars into encrypted ones.
    function wrap(address to, uint256 amount) external {
        underlying.transferFrom(msg.sender, address(this), amount);
        setBalance(to, FHE.add(confidentialBalanceOf[to], uint64(amount)));
    }

    function confidentialTransfer(address to, euint64 amount) external returns (euint64) {
        require(FHE.isSenderAllowed(amount), "not your number");
        return move(msg.sender, to, amount);
    }

    function confidentialTransferAndCall(
        address to,
        externalEuint64 encrypted,
        bytes calldata proof,
        bytes calldata data
    ) external returns (euint64 sent) {
        sent = move(msg.sender, to, FHE.fromExternal(encrypted, proof));
        FHE.allowTransient(sent, to);
        ebool accepted = IReceiver(to).onConfidentialTransferReceived(msg.sender, msg.sender, sent, data);
        move(to, msg.sender, FHE.select(accepted, FHE.asEuint64(0), sent)); // undo if refused
    }

    /// Sends nothing if the balance is too small. It can't refuse, because
    /// refusing would reveal something about the balance.
    function move(address from, address to, euint64 amount) private returns (euint64 sent) {
        sent = FHE.select(FHE.le(amount, confidentialBalanceOf[from]), amount, FHE.asEuint64(0));
        setBalance(from, FHE.sub(confidentialBalanceOf[from], sent));
        setBalance(to, FHE.add(confidentialBalanceOf[to], sent));
    }

    function setBalance(address owner, euint64 amount) private {
        confidentialBalanceOf[owner] = amount;
        FHE.allowThis(amount);
        FHE.allow(amount, owner);
    }
}
